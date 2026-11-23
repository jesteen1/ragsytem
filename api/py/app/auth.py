import hashlib
import hmac
import re
import secrets
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException, status
from pymongo import MongoClient
from pymongo.database import Database

from app import config


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def sanitize_company_usage_collection(company_name: str, company_id: str) -> str:
    """
    Build a dedicated MongoDB usage collection name for each company based on its company_name.
    Example: "Acme Corp" -> "acme_corp_usage"
    """
    base = re.sub(r"[^a-z0-9]+", "_", (company_name or "").strip().lower()).strip("_")
    if not base:
        base = re.sub(r"[^a-z0-9]+", "_", company_id.strip().lower()).strip("_") or "company"
    return f"{base}_usage"


def hash_password(password: str, salt: str | None = None) -> str:
    try:
        import bcrypt

        return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=10)).decode("utf-8")
    except ImportError:
        if salt is None:
            salt = secrets.token_hex(16)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash:
        return False
    if stored_hash.startswith("$2"):
        try:
            import bcrypt

            return bcrypt.checkpw(password.encode("utf-8"), stored_hash.encode("utf-8"))
        except ImportError:
            return False
    if "$" not in stored_hash:
        return False
    salt, _ = stored_hash.split("$", 1)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    candidate = f"{salt}${dk.hex()}"
    return hmac.compare_digest(candidate, stored_hash)


class MongoManager:
    def __init__(self, uri: str, db_name: str):
        self.client = MongoClient(uri, serverSelectionTimeoutMS=5000)
        self.db: Database = self.client[db_name]
        self.companies = self.db[config.MONGODB_COMPANIES_COLLECTION]
        self.users = self.db[config.MONGODB_USERS_COLLECTION]
        self.vectors = self.db[config.MONGODB_VECTOR_COLLECTION]

    def create_or_update_company_api(
        self,
        company_id: str,
        password: str,
        company_name: str,
        owner_email: str | None = None,
    ) -> dict[str, Any]:
        usage_collection_name = sanitize_company_usage_collection(company_name, company_id)
        existing = self.companies.find_one({"company_id": company_id})

        if existing:
            # Verify existing password or allow owner to set password if not set yet
            if existing.get("password_hash") and not verify_password(password, existing["password_hash"]):
                if owner_email and existing.get("owner_email") == owner_email:
                    self.companies.update_one(
                        {"company_id": company_id},
                        {
                            "$set": {
                                "password_hash": hash_password(password),
                                "company_name": company_name,
                                "usage_collection": usage_collection_name,
                                "updated_at": utc_now_iso(),
                            }
                        },
                    )
                else:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Invalid password for this company_id.",
                    )
            updated = self.companies.find_one({"company_id": company_id}, {"_id": 0, "password_hash": 0})
            return updated or {}

        now = utc_now_iso()
        doc = {
            "company_id": company_id,
            "company_name": company_name,
            "owner_email": owner_email or "",
            "password_hash": hash_password(password),
            "usage_collection": usage_collection_name,
            "token_limit": config.DEFAULT_COMPANY_TOKEN_LIMIT,
            "tokens_used": {
                "ingest_tokens": 0,
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "total_tokens": 0,
            },
            "api_status": "ACTIVE",
            "created_at": now,
            "updated_at": now,
        }
        self.companies.insert_one(doc)

        if owner_email:
            self.users.update_one(
                {"email": owner_email.lower().strip()},
                {
                    "$set": {
                        "company_id": company_id,
                        "company_name": company_name,
                        "api_created": True,
                        "updated_at": now,
                    }
                },
            )

        safe_doc = {k: v for k, v in doc.items() if k not in ("_id", "password_hash")}
        return safe_doc

    def verify_company_credentials(
        self,
        company_id: str,
        password: str,
        auto_register_on_missing: bool = False,
        company_name: str | None = None,
    ) -> dict[str, Any]:
        company = self.companies.find_one({"company_id": company_id})
        if not company:
            if not auto_register_on_missing:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Company '{company_id}' not found. Create your company API first.",
                )
            # Lookup user collection to see if company_id was created at signup
            user_doc = self.users.find_one({"company_id": company_id})
            resolved_name = (
                company_name
                or (user_doc.get("company_name") if user_doc else None)
                or company_id
            )
            owner_email = user_doc.get("email") if user_doc else None
            return self.create_or_update_company_api(
                company_id=company_id,
                password=password,
                company_name=resolved_name,
                owner_email=owner_email,
            )

        if password != "session_auth" and not verify_password(password, company.get("password_hash", "")):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid company_id or password.",
            )

        return {k: v for k, v in company.items() if k not in ("_id", "password_hash")}

    def record_token_usage(
        self,
        company_id: str,
        endpoint: str,
        request_type: str,
        input_summary: str,
        ingest_tokens: int = 0,
        prompt_tokens: int = 0,
        completion_tokens: int = 0,
    ) -> dict[str, Any]:
        """
        Increments the company's cumulative token counters AND saves a detailed request record
        into the separate MongoDB collection named after that company (<company_name>_usage).
        """
        request_total = ingest_tokens + prompt_tokens + completion_tokens
        company = self.companies.find_one({"company_id": company_id})
        if not company:
            raise HTTPException(status_code=404, detail="Company not found when recording token usage.")

        company_name = company.get("company_name") or company_id
        usage_collection_name = company.get("usage_collection") or sanitize_company_usage_collection(
            company_name, company_id
        )
        token_limit = int(company.get("token_limit", config.DEFAULT_COMPANY_TOKEN_LIMIT))

        prev_used = company.get("tokens_used", {})
        new_ingest = int(prev_used.get("ingest_tokens", 0)) + ingest_tokens
        new_prompt = int(prev_used.get("prompt_tokens", 0)) + prompt_tokens
        new_completion = int(prev_used.get("completion_tokens", 0)) + completion_tokens
        new_total = int(prev_used.get("total_tokens", 0)) + request_total
        remaining = max(0, token_limit - new_total)
        usage_status = "ACTIVE" if remaining > 0 else "LIMIT_REACHED"
        now = utc_now_iso()

        self.companies.update_one(
            {"company_id": company_id},
            {
                "$set": {
                    "usage_collection": usage_collection_name,
                    "tokens_used": {
                        "ingest_tokens": new_ingest,
                        "prompt_tokens": new_prompt,
                        "completion_tokens": new_completion,
                        "total_tokens": new_total,
                    },
                    "api_status": usage_status,
                    "updated_at": now,
                }
            },
        )

        usage_record = {
            "company_id": company_id,
            "company_name": company_name,
            "usage_collection": usage_collection_name,
            "endpoint": endpoint,
            "request_type": request_type,
            "input_summary": input_summary[:200],
            "ingest_tokens": ingest_tokens,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "request_total_tokens": request_total,
            "cumulative_tokens_used": new_total,
            "token_limit": token_limit,
            "remaining_tokens": remaining,
            "usage_status": usage_status,
            "timestamp": now,
        }

        # Insert into the separate collection named after the company
        company_usage_col = self.db[usage_collection_name]
        company_usage_col.insert_one(dict(usage_record))

        return usage_record

    def get_company_dashboard(self, company_id: str) -> dict[str, Any]:
        company = self.companies.find_one({"company_id": company_id})
        if not company:
            user_doc = self.users.find_one({"company_id": company_id})
            return {
                "api_created": False,
                "company_id": company_id,
                "company_name": user_doc.get("company_name", "") if user_doc else "",
                "usage_collection": sanitize_company_usage_collection(
                    user_doc.get("company_name", "") if user_doc else "",
                    company_id,
                ),
                "api_status": "NOT_CREATED",
                "token_limit": config.DEFAULT_COMPANY_TOKEN_LIMIT,
                "tokens_used": {
                    "ingest_tokens": 0,
                    "prompt_tokens": 0,
                    "completion_tokens": 0,
                    "total_tokens": 0,
                },
                "remaining_tokens": config.DEFAULT_COMPANY_TOKEN_LIMIT,
                "usage_logs": [],
                "documents": [],
            }

        company_name = company.get("company_name") or company_id
        usage_collection_name = company.get("usage_collection") or sanitize_company_usage_collection(
            company_name, company_id
        )
        tokens_used = company.get(
            "tokens_used",
            {"ingest_tokens": 0, "prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
        )
        token_limit = int(company.get("token_limit", config.DEFAULT_COMPANY_TOKEN_LIMIT))
        remaining = max(0, token_limit - int(tokens_used.get("total_tokens", 0)))

        # Read request-by-request usage history from the dedicated company usage collection
        usage_col = self.db[usage_collection_name]
        logs_cursor = usage_col.find({"company_id": company_id}, {"_id": 0}).sort("timestamp", -1).limit(50)
        usage_logs = list(logs_cursor)

        # Aggregate documents uploaded for this company_id (or auto-detect existing chunks in MongoDB)
        raw_docs = list(
            self.vectors.find(
                {"$or": [{"company_id": company_id}, {"metadata.company_id": company_id}]},
                {"source": 1, "metadata": 1, "text": 1, "page_content": 1},
            )
        )
        if not raw_docs:
            raw_docs = list(
                self.vectors.find({}, {"source": 1, "metadata": 1, "text": 1, "page_content": 1}).limit(2000)
            )

        counts: dict[str, int] = {}
        for d in raw_docs:
            txt = str(d.get("text") or d.get("page_content") or "")
            if txt.startswith("%PDF-"):
                continue
            meta = d.get("metadata") if isinstance(d.get("metadata"), dict) else {}
            src = str(d.get("source") or meta.get("source") or "mongodb_document")
            counts[src] = counts.get(src, 0) + 1

        docs = [{"source": s, "chunks": c} for s, c in sorted(counts.items())]

        return {
            "api_created": True,
            "company_id": company_id,
            "company_name": company_name,
            "usage_collection": usage_collection_name,
            "api_status": company.get("api_status", "ACTIVE"),
            "token_limit": token_limit,
            "tokens_used": tokens_used,
            "remaining_tokens": remaining,
            "usage_logs": usage_logs,
            "documents": docs,
            "created_at": company.get("created_at"),
        }
