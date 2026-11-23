import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  extractSessionToken,
  getAuthenticatedUserFromToken,
  SESSION_COOKIE_NAME,
} from "@/api/js/auth";
import { createCompanyApi } from "@/api/js/client";

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const token = extractSessionToken(request, cookieToken);
    const authUser = await getAuthenticatedUserFromToken(token);

    const body = await request.json();
    const companyName = String(body.company_name || authUser?.company_name || "").trim();
    const password = String(body.password || "");
    const companyId = String(authUser?.company_id || body.company_id || "").trim();

    if (!companyId) {
      return NextResponse.json(
        { error: "Authentication required. Please log in with Email OTP first." },
        { status: 401 }
      );
    }

    if (!companyName || password.length < 4) {
      return NextResponse.json(
        { error: "Company name and an API password (at least 4 characters) are required." },
        { status: 400 }
      );
    }

    const result = await createCompanyApi({
      company_id: companyId,
      company_name: companyName,
      password,
      owner_email: authUser?.email,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to create Company API." },
      { status: 400 }
    );
  }
}
