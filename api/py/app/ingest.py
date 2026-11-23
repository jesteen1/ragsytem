import io
import math
from pathlib import Path
from typing import Any

from fastapi import HTTPException, UploadFile, status
from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_mongodb import MongoDBAtlasVectorSearch
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader

from app import config
from app.auth import MongoManager, utc_now_iso


def estimate_token_count(text: str) -> int:
    """Estimate token count (~4 characters or ~0.75 words per token)."""
    if not text:
        return 0
    word_count = len(text.split())
    char_est = math.ceil(len(text) / 4)
    word_est = math.ceil(word_count * 1.33)
    return max(1, max(char_est, word_est))


def extract_text_from_upload(filename: str, raw_bytes: bytes) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in config.ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension '{ext}'. Allowed formats: .pdf, .txt, .md",
        )

    if ext == ".pdf":
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages_text: list[str] = []
        for page in reader.pages:
            page_str = page.extract_text() or ""
            if page_str.strip():
                pages_text.append(page_str.strip())
        text = "\n\n".join(pages_text)
    else:
        try:
            text = raw_bytes.decode("utf-8")
        except UnicodeDecodeError:
            text = raw_bytes.decode("latin-1", errors="ignore")

    if not text.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File '{filename}' contains no extractable text.",
        )
    return text


class FileVectorIngestor:
    def __init__(self, mongo_mgr: MongoManager, embeddings: HuggingFaceEmbeddings):
        self.mongo_mgr = mongo_mgr
        self.embeddings = embeddings
        self.splitter = RecursiveCharacterTextSplitter(
            chunk_size=config.CHUNK_SIZE,
            chunk_overlap=config.CHUNK_OVERLAP,
            separators=["\n\n", "\n", ". ", " ", ""],
        )
        self.vector_store = MongoDBAtlasVectorSearch(
            collection=self.mongo_mgr.vectors,
            embedding=self.embeddings,
            index_name=config.MONGODB_VECTOR_INDEX,
            text_key="text",
            embedding_key="embedding",
        )

    async def ingest_file(
        self,
        upload_file: UploadFile,
        company_id: str,
        password: str,
        company_name: str | None = None,
    ) -> dict[str, Any]:
        # 1. Authenticate (or auto-register) company_id + password
        company = self.mongo_mgr.verify_company_credentials(
            company_id=company_id,
            password=password,
            auto_register_on_missing=True,
            company_name=company_name,
        )
        resolved_company_name = company.get("company_name") or company_name or company_id
        filename = Path(upload_file.filename or "document.txt").name

        # 2. Read & convert file (.pdf, .txt, .md) to text
        raw_bytes = await upload_file.read()
        raw_text = extract_text_from_upload(filename, raw_bytes)

        # 3. Split text into chunks with LangChain RecursiveCharacterTextSplitter
        chunks = self.splitter.split_text(raw_text)
        if not chunks:
            raise HTTPException(status_code=400, detail="No text chunks produced from file.")

        # Remove previous chunks of the same filename for this company_id to avoid duplicates
        self.mongo_mgr.vectors.delete_many({"company_id": company_id, "source": filename})

        now = utc_now_iso()
        lc_documents: list[Document] = []
        total_ingest_tokens = 0

        for idx, chunk_text in enumerate(chunks):
            total_ingest_tokens += estimate_token_count(chunk_text)
            lc_documents.append(
                Document(
                    page_content=chunk_text,
                    metadata={
                        "company_id": company_id,
                        "company_name": resolved_company_name,
                        "source": filename,
                        "chunk": idx,
                        "created_at": now,
                    },
                )
            )

        # 4. Vectorize and store in MongoDB via LangChain MongoDBAtlasVectorSearch
        self.vector_store.add_documents(lc_documents)

        # 5. Record embedding token usage into companies AND the dedicated <company_name>_usage collection
        usage_record = self.mongo_mgr.record_token_usage(
            company_id=company_id,
            endpoint="/ingest",
            request_type="FILE_INGEST",
            input_summary=f"{filename} ({len(lc_documents)} chunks)",
            ingest_tokens=total_ingest_tokens,
            prompt_tokens=0,
            completion_tokens=0,
        )

        return {
            "status": "ok",
            "company_id": company_id,
            "company_name": resolved_company_name,
            "filename": filename,
            "chunks_stored": len(lc_documents),
            "token_usage": {
                "ingest_tokens": total_ingest_tokens,
                "request_total_tokens": total_ingest_tokens,
                "cumulative_tokens_used": usage_record["cumulative_tokens_used"],
                "token_limit": usage_record["token_limit"],
                "remaining_tokens": usage_record["remaining_tokens"],
                "usage_collection": usage_record["usage_collection"],
                "usage_status": usage_record["usage_status"],
            },
        }
