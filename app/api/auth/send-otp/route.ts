import { NextResponse } from "next/server";
import { sendEmailOtp } from "@/api/js/auth";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = String(body.email || "");
    const companyName = String(body.company_name || "");
    const password = String(body.password || "");

    const result = await sendEmailOtp(email, companyName, password);
    return NextResponse.json(result, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to send verification OTP." },
      { status: 400 }
    );
  }
}
