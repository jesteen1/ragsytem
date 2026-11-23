import os
from pathlib import Path
from dotenv import load_dotenv

# Resolve project directories (works both in /workspace/token-project/aiservice/api/py and /workspace/token-project/api/py)
PY_APP_DIR = Path(__file__).resolve().parent
PY_API_DIR = PY_APP_DIR.parent
PARENT_DIR = PY_API_DIR.parent

if (PARENT_DIR / "next.config.ts").exists():
    # Inside aiservice/api/py
    AISERVICE_DIR = PARENT_DIR
    PROJECT_DIR = AISERVICE_DIR.parent
else:
    # Inside token-project/api/py
    PROJECT_DIR = PARENT_DIR
    AISERVICE_DIR = PROJECT_DIR / "aiservice"

SHARED_ENV_PATH = AISERVICE_DIR / ".env"

# Load the single common .env shared by React/Next.js, Python, and Vercel
# override=False ensures Vercel production environment variables take precedence
if SHARED_ENV_PATH.exists():
    load_dotenv(dotenv_path=SHARED_ENV_PATH, override=False)
else:
    load_dotenv(override=False)

# 1. MongoDB Atlas Vector Search Configuration
MONGODB_URI = os.getenv(
    "MONGODB_URI",
    "mongodb+srv://<username>:<password>@<cluster-url>/?retryWrites=true&w=majority",
)
MONGODB_DB_NAME = os.getenv("MONGODB_DB_NAME", "company_rag_db")
MONGODB_VECTOR_COLLECTION = os.getenv("MONGODB_VECTOR_COLLECTION", "vector_documents")
MONGODB_COMPANIES_COLLECTION = os.getenv("MONGODB_COMPANIES_COLLECTION", "companies")
MONGODB_USERS_COLLECTION = os.getenv("MONGODB_USERS_COLLECTION", "users")
MONGODB_VECTOR_INDEX = os.getenv("MONGODB_VECTOR_INDEX", "vector_index")

# 2. Token Quota Configuration
DEFAULT_COMPANY_TOKEN_LIMIT = int(os.getenv("DEFAULT_COMPANY_TOKEN_LIMIT", "100000"))

# 3. LangChain & Embedding Configuration
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
EMBEDDING_DIMENSIONS = int(os.getenv("EMBEDDING_DIMENSIONS", "384"))
CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", "800"))
CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", "150"))
TOP_K = int(os.getenv("TOP_K", "4"))

# 4. Local GGUF LLM Configuration
MODEL_PATH = Path(
    os.getenv("MODEL_PATH", str(PROJECT_DIR / "models" / "Qwen2.5-3B-Instruct-Q8_0.gguf"))
)
N_CTX = int(os.getenv("N_CTX", "4096"))
N_THREADS = int(os.getenv("N_THREADS", str(os.cpu_count() or 4)))
N_GPU_LAYERS = int(os.getenv("N_GPU_LAYERS", "0"))
MAX_TOKENS = int(os.getenv("MAX_TOKENS", "512"))
TEMPERATURE = float(os.getenv("TEMPERATURE", "0.2"))

ALLOWED_EXTENSIONS = {".pdf", ".txt", ".md"}
