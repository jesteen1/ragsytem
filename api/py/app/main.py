from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from langchain_huggingface import HuggingFaceEmbeddings
from pydantic import BaseModel, Field

from app import config
from app.auth import MongoManager
from app.ingest import FileVectorIngestor
from app.rag import CompanyRagEngine, LocalQwenLLM


@asynccontextmanager
async def lifespan(app: FastAPI):
    mongo_mgr = MongoManager(config.MONGODB_URI, config.MONGODB_DB_NAME)
    embeddings = HuggingFaceEmbeddings(model_name=config.EMBEDDING_MODEL)
    llm = LocalQwenLLM(config.MODEL_PATH)

    app.state.mongo_mgr = mongo_mgr
    app.state.ingestor = FileVectorIngestor(mongo_mgr, embeddings)
    app.state.rag_engine = CompanyRagEngine(mongo_mgr, embeddings, llm)
    yield


app = FastAPI(
    title="Company Multi-Tenant RAG & Token Tracking API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_mongo(request: Request) -> MongoManager:
    return request.app.state.mongo_mgr


def get_ingestor(request: Request) -> FileVectorIngestor:
    return request.app.state.ingestor


def get_rag(request: Request) -> CompanyRagEngine:
    return request.app.state.rag_engine


class CreateCompanyApiIn(BaseModel):
    company_id: str = Field(min_length=2, max_length=120)
    company_name: str = Field(min_length=1, max_length=150)
    password: str = Field(min_length=4, max_length=200)
    owner_email: str | None = None


class CompanyDashboardIn(BaseModel):
    company_id: str = Field(min_length=2, max_length=120)


class ChatRequestIn(BaseModel):
    company_id: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=4, max_length=200)
    question: str = Field(min_length=1, max_length=4000)
    top_k: int = Field(default=config.TOP_K, ge=1, le=20)


class DeleteDocIn(BaseModel):
    company_id: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=4, max_length=200)
    source: str = Field(min_length=1, max_length=260)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "python-rag-api",
        "mongodb_db": config.MONGODB_DB_NAME,
        "vector_collection": config.MONGODB_VECTOR_COLLECTION,
        "vector_index": config.MONGODB_VECTOR_INDEX,
        "embedding_model": config.EMBEDDING_MODEL,
        "llm_model": config.MODEL_PATH.name,
    }


@app.post("/company/create-api", status_code=201)
def create_company_api(
    body: CreateCompanyApiIn,
    mongo: MongoManager = Depends(get_mongo),
):
    company_doc = mongo.create_or_update_company_api(
        company_id=body.company_id.strip(),
        password=body.password,
        company_name=body.company_name.strip(),
        owner_email=body.owner_email,
    )
    return {
        "status": "ok",
        "company": company_doc,
    }


@app.post("/company/dashboard")
def company_dashboard(
    body: CompanyDashboardIn,
    mongo: MongoManager = Depends(get_mongo),
):
    return mongo.get_company_dashboard(body.company_id.strip())


@app.post("/ingest", status_code=201)
async def ingest_company_file(
    file: UploadFile = File(...),
    company_id: str = Form(...),
    password: str = Form(...),
    company_name: str | None = Form(default=None),
    ingestor: FileVectorIngestor = Depends(get_ingestor),
):
    return await ingestor.ingest_file(
        upload_file=file,
        company_id=company_id.strip(),
        password=password,
        company_name=company_name,
    )


@app.post("/chat")
def chat_company_rag(
    body: ChatRequestIn,
    rag: CompanyRagEngine = Depends(get_rag),
):
    return rag.answer_question(
        company_id=body.company_id.strip(),
        password=body.password,
        question=body.question.strip(),
        top_k=body.top_k,
    )


@app.delete("/documents")
def delete_company_document(
    body: DeleteDocIn,
    mongo: MongoManager = Depends(get_mongo),
):
    mongo.verify_company_credentials(body.company_id.strip(), body.password)
    res = mongo.vectors.delete_many(
        {"company_id": body.company_id.strip(), "source": body.source}
    )
    return {
        "status": "ok",
        "company_id": body.company_id.strip(),
        "source": body.source,
        "deleted_chunks": res.deleted_count,
    }
