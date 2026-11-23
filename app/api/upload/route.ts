import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  extractSessionToken,
  getAuthenticatedUserFromToken,
  SESSION_COOKIE_NAME,
} from "@/api/js/auth";
import { uploadCompanyFileToPython } from "@/api/js/client";

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const token = extractSessionToken(request, cookieToken);
    const authUser = await getAuthenticatedUserFromToken(token);

    const formData = await request.formData();
    const file = formData.get("file");
    const headerApiKey =
      request.headers.get("x-api-key") ||
      (request.headers.get("authorization")?.startsWith("Bearer vp_live_")
        ? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
        : "");
    const apiKey = String(formData.get("api_key") || headerApiKey || "").trim();
    const companyId = String(
      formData.get("company_id") || authUser?.company_id || ""
    ).trim();
    const password = String(formData.get("password") || "");

    if (!file || (!companyId && !apiKey)) {
      return NextResponse.json(
        { error: "file and either api_key or company_id are required." },
        { status: 400 }
      );
    }

    if (companyId && !formData.get("company_id")) {
      formData.set("company_id", companyId);
    }

    const trustedSessionAuth = Boolean(
      apiKey || (authUser && authUser.company_id === companyId)
    );

    if (!trustedSessionAuth && !password) {
      return NextResponse.json(
        { error: "Provide x-api-key (or api_key) or company password when calling /api/upload externally." },
        { status: 401 }
      );
    }

    const result = await uploadCompanyFileToPython(
      formData,
      trustedSessionAuth,
      apiKey || undefined
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "File conversion and vector ingestion failed." },
      { status: 400 }
    );
  }
}
