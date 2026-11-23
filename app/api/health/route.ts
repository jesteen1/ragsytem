import { NextResponse } from "next/server";

export async function GET(request: Request) {
  // Access request.url so Next.js cacheComponents treats this route handler as dynamic at request time
  const url = new URL(request.url);
  const pythonApiUrl = process.env.PYTHON_API_URL || "http://127.0.0.1:8000";

  let pythonStatus = "offline_fallback_active";
  try {
    const res = await fetch(`${pythonApiUrl}/health`);
    if (res.ok) {
      pythonStatus = "connected";
    }
  } catch {
    pythonStatus = "offline_fallback_active";
  }

  return NextResponse.json({
    status: "ok",
    js_api: "online",
    python_api: pythonStatus,
    python_api_url: pythonApiUrl,
    mongodb_db: process.env.MONGODB_DB_NAME || "company_rag_db",
    path: url.pathname,
  });
}
