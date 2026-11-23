import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  extractSessionToken,
  getAuthenticatedUserFromToken,
  SESSION_COOKIE_NAME,
} from "@/api/js/auth";
import { fetchCompanyDashboard } from "@/api/js/client";

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const token = extractSessionToken(request, cookieToken);
    const authUser = await getAuthenticatedUserFromToken(token);

    const body = await request.json().catch(() => ({}));
    const companyId = String(body.company_id || authUser?.company_id || "").trim();

    if (!companyId) {
      return NextResponse.json(
        { error: "company_id is required." },
        { status: 400 }
      );
    }

    const dashboardData = await fetchCompanyDashboard(companyId);
    return NextResponse.json(dashboardData, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load company dashboard." },
      { status: 400 }
    );
  }
}
