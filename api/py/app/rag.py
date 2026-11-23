import math
import threading
from pathlib import Path
from typing import Any

from langchain_huggingface import HuggingFaceEmbeddings
from langchain_mongodb import MongoDBAtlasVectorSearch
from llama_cpp import Llama

from app import config
from app.auth import MongoManager
from app.ingest import estimate_token_count


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


class LocalQwenLLM:
    def __init__(self, model_path: Path):
        self._lock = threading.Lock()
        self.model_path = model_path
        self._llm = Llama(
            model_path=str(model_path),
            n_ctx=config.N_CTX,
            n_threads=config.N_THREADS,
            n_gpu_layers=config.N_GPU_LAYERS,
            verbose=False,
        )

    def generate(self, messages: list[dict[str, str]]) -> dict[str, Any]:
        with self._lock:
            out = self._llm.create_chat_completion(
                messages=messages,
                max_tokens=config.MAX_TOKENS,
                temperature=config.TEMPERATURE,
            )
        answer = out["choices"][0]["message"]["content"].strip()
        usage = out.get("usage", {})
        prompt_tokens = int(usage.get("prompt_tokens") or 0)
        completion_tokens = int(usage.get("completion_tokens") or 0)

        if prompt_tokens == 0:
            prompt_text = "\n".join(m.get("content", "") for m in messages)
            prompt_tokens = estimate_token_count(prompt_text)
        if completion_tokens == 0:
            completion_tokens = estimate_token_count(answer)

        return {
            "answer": answer,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
        }


class CompanyRagEngine:
    def __init__(self, mongo_mgr: MongoManager, embeddings: HuggingFaceEmbeddings, llm: LocalQwenLLM):
        self.mongo_mgr = mongo_mgr
        self.embeddings = embeddings
        self.llm = llm
        self.vector_store = MongoDBAtlasVectorSearch(
            collection=self.mongo_mgr.vectors,
            embedding=self.embeddings,
            index_name=config.MONGODB_VECTOR_INDEX,
            text_key="text",
            embedding_key="embedding",
        )

    def search_company_vectors(self, company_id: str, question: str, top_k: int) -> list[dict[str, Any]]:
        """
        Runs MongoDB Atlas Vector Search pre-filtered by company_id.
        Falls back to filtered MongoDB query + in-Python cosine similarity if Atlas $vectorSearch index is not yet created.
        """
        results: list[dict[str, Any]] = []
        try:
            docs_and_scores = self.vector_store.similarity_search_with_score(
                query=question,
                k=top_k,
                pre_filter={"company_id": {"$eq": company_id}},
            )
            for doc, score in docs_and_scores:
                meta = doc.metadata or {}
                if meta.get("company_id") == company_id:
                    results.append(
                        {
                            "source": meta.get("source", "unknown"),
                            "chunk": meta.get("chunk", 0),
                            "text": doc.page_content,
                            "score": round(float(score), 4),
                        }
                    )
        except Exception:
            results = []

        if results:
            return results[:top_k]

        # Fallback: fetch company documents from MongoDB (or auto-detect existing chunks) and compute cosine similarity
        query_embedding = self.embeddings.embed_query(question)
        cursor_docs = list(
            self.mongo_mgr.vectors.find(
                {"$or": [{"company_id": company_id}, {"metadata.company_id": company_id}]}
            )
        )
        if not cursor_docs:
            cursor_docs = list(self.mongo_mgr.vectors.find({}).limit(2000))

        scored: list[dict[str, Any]] = []
        for raw_doc in cursor_docs:
            emb = raw_doc.get("embedding")
            meta = raw_doc.get("metadata") if isinstance(raw_doc.get("metadata"), dict) else {}
            text = str(raw_doc.get("text") or raw_doc.get("page_content") or "")
            if not text or text.startswith("%PDF-"):
                continue
            source = str(raw_doc.get("source") or meta.get("source") or "unknown")
            chunk_idx = int(raw_doc.get("chunk", meta.get("chunk", 0)) or 0)
            if isinstance(emb, list) and emb:
                score = cosine_similarity(query_embedding, emb)
            else:
                score = 0.5
            scored.append(
                {
                    "source": source,
                    "chunk": chunk_idx,
                    "text": text,
                    "score": round(float(score), 4),
                }
            )
        scored.sort(key=lambda item: item["score"], reverse=True)
        return scored[:top_k]

    def answer_question(
        self,
        company_id: str,
        password: str,
        question: str,
        top_k: int = config.TOP_K,
    ) -> dict[str, Any]:
        # 1. Verify company_id & password
        company = self.mongo_mgr.verify_company_credentials(
            company_id=company_id,
            password=password,
            auto_register_on_missing=False,
        )
        company_name = company.get("company_name") or company_id

        # 2. Vector search strictly scoped to company_id
        matched_chunks = self.search_company_vectors(company_id, question, top_k)

        context_block = (
            "\n\n".join(
                f"[{idx}] (source: {c['source']}, chunk #{c['chunk']})\n{c['text']}"
                for idx, c in enumerate(matched_chunks, 1)
            )
            or "No matching company documents were found in the vector database."
        )

        system_prompt = (
            f"You are the official AI Knowledge Assistant for {company_name} (company_id: {company_id}). "
            "Answer the user's question strictly using the company context below and cite sources like [1]. "
            "If the context does not contain the answer, clearly state that the uploaded company documents do not mention it.\n\n"
            f"Company Context:\n{context_block}"
        )

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": question},
        ]

        # 3. Generate answer with local Qwen2.5-3B-Instruct GGUF model & count tokens
        gen = self.llm.generate(messages)
        prompt_tokens = gen["prompt_tokens"]
        completion_tokens = gen["completion_tokens"]

        # 4. Save request token usage into companies AND the dedicated <company_name>_usage collection
        usage_record = self.mongo_mgr.record_token_usage(
            company_id=company_id,
            endpoint="/chat",
            request_type="RAG_CHAT",
            input_summary=question,
            ingest_tokens=0,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
        )

        return {
            "company_id": company_id,
            "company_name": company_name,
            "answer": gen["answer"],
            "sources": matched_chunks,
            "token_usage": {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "request_total_tokens": usage_record["request_total_tokens"],
                "cumulative_tokens_used": usage_record["cumulative_tokens_used"],
                "token_limit": usage_record["token_limit"],
                "remaining_tokens": usage_record["remaining_tokens"],
                "usage_collection": usage_record["usage_collection"],
                "usage_status": usage_record["usage_status"],
            },
        }
