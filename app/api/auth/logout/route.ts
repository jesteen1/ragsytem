import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/api/js/auth";

export async function POST() {
  const response = NextResponse.json(
    { status: "ok", logged_out: true },
    { status: 200 }
  );
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return response;
}
