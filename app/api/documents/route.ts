import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  extractSessionToken,
  getAuthenticatedUserFromToken,
  SESSION_COOKIE_NAME,
} from "@/api/js/auth";
import { deleteCompanyDocumentInPython } from "@/api/js/client";

export async function DELETE(request: Request) {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const token = extractSessionToken(request, cookieToken);
    const authUser = await getAuthenticatedUserFromToken(token);

    const body = await request.json();
    const companyId = String(body.company_id || authUser?.company_id || "").trim();
    const password = String(body.password || "");
    const source = String(body.source || "").trim();

    if (!companyId || !source) {
      return NextResponse.json(
        { error: "company_id and source are required." },
        { status: 400 }
      );
    }

    const trustedSessionAuth = Boolean(
      authUser && authUser.company_id === companyId
    );

    const result = await deleteCompanyDocumentInPython(
      {
        company_id: companyId,
        password,
        source,
      },
      trustedSessionAuth
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to delete document." },
      { status: 400 }
    );
  }
}
