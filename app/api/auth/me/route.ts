import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  extractSessionToken,
  getAuthenticatedUserFromToken,
  SESSION_COOKIE_DAYS,
  SESSION_COOKIE_NAME,
} from "@/api/js/auth";

export async function GET(request: Request) {
  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const token = extractSessionToken(request, cookieToken);
  const user = await getAuthenticatedUserFromToken(token);

  if (!user) {
    return NextResponse.json({ authenticated: false, user: null }, { status: 401 });
  }

  return NextResponse.json(
    {
      authenticated: true,
      user,
      cookie_expires_in_days: SESSION_COOKIE_DAYS,
      cookie_expires_at: new Date(user.exp).toISOString(),
    },
    { status: 200 }
  );
}
