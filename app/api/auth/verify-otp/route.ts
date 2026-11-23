import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_DAYS,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  verifyEmailOtp,
} from "@/api/js/auth";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = String(body.email || "");
    const otp = String(body.otp || "");
    const companyName = String(body.company_name || "");
    const password = String(body.password || "");

    const { user, session } = await verifyEmailOtp(email, otp, companyName, password);

    const isHttps = request.url.startsWith("https://");

    const response = NextResponse.json(
      {
        status: "ok",
        user,
        session_token: session.token,
        cookie_expires_in_days: SESSION_COOKIE_DAYS,
        cookie_expires_at: session.expiresAt.toISOString(),
      },
      { status: 200 }
    );

    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: session.token,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE_SECONDS,
      expires: session.expiresAt,
      secure: isHttps,
    });

    return response;
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "OTP verification failed." },
      { status: 400 }
    );
  }
}
