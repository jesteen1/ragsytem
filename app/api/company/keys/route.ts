import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  extractSessionToken,
  getAuthenticatedUserFromToken,
  SESSION_COOKIE_NAME,
} from "@/api/js/auth";
import {
  createPersonalApiKey,
  deletePersonalApiKey,
  listPersonalApiKeys,
} from "@/api/js/client";

export async function GET(request: Request) {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const token = extractSessionToken(request, cookieToken);
    const authUser = await getAuthenticatedUserFromToken(token);

    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const keys = await listPersonalApiKeys(authUser.company_id);
    return NextResponse.json({ api_keys: keys }, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to list API keys." },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const token = extractSessionToken(request, cookieToken);
    const authUser = await getAuthenticatedUserFromToken(token);

    if (!authUser) {
      return NextResponse.json(
        { error: "Authentication required. Please log in first." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const keyName = String(body.key_name || "Personal API Key").trim();
    const companyName = String(body.company_name || authUser.company_name || "").trim();

    const createdKey = await createPersonalApiKey({
      company_id: authUser.company_id,
      company_name: companyName || authUser.company_id,
      owner_email: authUser.email,
      key_name: keyName,
    });

    return NextResponse.json(
      { status: "ok", api_key: createdKey },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to create API key." },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const token = extractSessionToken(request, cookieToken);
    const authUser = await getAuthenticatedUserFromToken(token);

    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const keyId = String(body.key_id || "").trim();
    if (!keyId) {
      return NextResponse.json({ error: "key_id is required." }, { status: 400 });
    }

    const res = await deletePersonalApiKey({
      company_id: authUser.company_id,
      key_id: keyId,
    });
    return NextResponse.json({ status: "ok", ...res }, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to delete API key." },
      { status: 400 }
    );
  }
}
