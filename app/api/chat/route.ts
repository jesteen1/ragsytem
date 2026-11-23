import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  extractSessionToken,
  getAuthenticatedUserFromToken,
  SESSION_COOKIE_NAME,
} from "@/api/js/auth";
import { queryCompanyRagInPython } from "@/api/js/client";

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const token = extractSessionToken(request, cookieToken);
    const authUser = await getAuthenticatedUserFromToken(token);

    const body = await request.json();
    const headerApiKey =
      request.headers.get("x-api-key") ||
      (request.headers.get("authorization")?.startsWith("Bearer vp_live_")
        ? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
        : "");
    const apiKey = String(body.api_key || headerApiKey || "").trim();
    const companyId = String(body.company_id || authUser?.company_id || "").trim();
    const password = String(body.password || "");
    const question = String(body.question || "").trim();
    const topK = Number(body.top_k || 4);

    if (!question || (!companyId && !apiKey)) {
      return NextResponse.json(
        { error: "question and either api_key or company_id are required." },
        { status: 400 }
      );
    }

    const trustedSessionAuth = Boolean(
      apiKey || (authUser && authUser.company_id === companyId)
    );

    if (!trustedSessionAuth && !password) {
      return NextResponse.json(
        { error: "Provide x-api-key (or api_key) or company password when calling /api/chat externally." },
        { status: 401 }
      );
    }

    const result = await queryCompanyRagInPython(
      {
        company_id: companyId,
        password,
        api_key: apiKey || undefined,
        question,
        top_k: topK,
      },
      trustedSessionAuth
    );

    return NextResponse.json(result, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "RAG chat query failed." },
      { status: 400 }
    );
  }
}
