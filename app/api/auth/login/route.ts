import { NextResponse } from "next/server";
import {
  loginWithEmailAndPassword,
  SESSION_COOKIE_DAYS,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/api/js/auth";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = String(body.email || "");
    const password = String(body.password || "");

    const { user, session } = await loginWithEmailAndPassword(email, password);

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
      { error: err?.message || "Invalid email or password." },
      { status: 401 }
    );
  }
}
