"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const CLIENT_TEMP_MAIL_REGEX =
  /@(tempmail|temp-mail|trashmail|mailinator|guerrillamail|10minutemail|20minutemail|yopmail|throwaway|fakeinbox|fakemail|dispostable|burnermail|sharklasers|maildrop|getnada|mohmal|emailondeck|spamgourmet|mailnesia)\./i;

export default function SignupPage() {
  const router = useRouter();
  const [step, setStep] = useState<"details" | "otp">("details");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const isTempEmailClient = CLIENT_TEMP_MAIL_REGEX.test(email.trim());

  async function handleSignupSendOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (isTempEmailClient) {
      setError(
        "Temporary or disposable email addresses are blocked. Please use a valid company or personal email."
      );
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        cache: "no-store",
        body: JSON.stringify({
          company_name: companyName.trim(),
          email: email.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to send verification OTP to your email.");
      }

      setOtp("");
      setInfoMessage(
        data.message ||
          `A 6-digit verification OTP has been sent to ${email.trim()}. Please check your email inbox.`
      );
      setStep("otp");
    } catch (err: any) {
      setError(err?.message || "Could not send verification OTP email.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifySignupOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        cache: "no-store",
        body: JSON.stringify({
          company_name: companyName.trim(),
          email: email.trim(),
          password,
          otp: otp.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Invalid OTP code.");
      }

      if (typeof window !== "undefined") {
        if (data.session_token) {
          localStorage.setItem("vp_session_token", data.session_token);
        }
        if (data.user) {
          localStorage.setItem("vp_user", JSON.stringify(data.user));
        }
        if (data.cookie_expires_at) {
          localStorage.setItem("vp_cookie_exp", data.cookie_expires_at);
        }
      }

      router.push("/dashboard");
    } catch (err: any) {
      setError(err?.message || "OTP verification failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between">
      <header className="border-b border-slate-800/80 px-6 h-16 flex items-center justify-between max-w-6xl w-full mx-auto">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white">
            VP
          </div>
          <span className="font-semibold text-white">VectorPulse</span>
        </Link>
        <div className="flex items-center gap-4 text-xs">
          <Link
            href="/login"
            className="text-indigo-400 hover:text-indigo-300 font-medium transition-colors"
          >
            Already have an account? Sign In →
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-8 shadow-2xl">
          <div className="mb-6">
            <span className="text-xs font-mono uppercase tracking-wider text-indigo-400">
              Company Sign Up • Bcrypt Password • Email OTP
            </span>
            <h1 className="text-2xl font-bold text-white mt-1">
              {step === "details"
                ? "Create Your Company Account"
                : "Verify Email OTP to Complete Sign Up"}
            </h1>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              {step === "details"
                ? "Enter your Company Name, valid Email ID, and Password (encrypted with bcrypt). We will send a 6-digit OTP to your email inbox to verify and log you in."
                : `Enter the 6-digit verification code sent to ${email}. Once verified, your company_id will be created and you will be logged in immediately.`}
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          {infoMessage && (
            <div className="mb-5 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              {infoMessage}
            </div>
          )}

          {step === "details" ? (
            <form onSubmit={handleSignupSendOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Company Name
                </label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Acme Corp"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Auto-creates your <code className="text-slate-400">company_id</code> in{" "}
                  <code className="text-slate-400">users</code> and your{" "}
                  <code className="text-slate-400">&lt;company_name&gt;_usage</code> collection.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Company or Personal Email ID
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="founder@yourcompany.com"
                  className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border text-sm text-white focus:outline-none ${
                    isTempEmailClient
                      ? "border-rose-500 focus:border-rose-500"
                      : "border-slate-800 focus:border-indigo-500"
                  }`}
                />
                {isTempEmailClient && (
                  <p className="text-[11px] text-rose-400 mt-1">
                    Temporary/disposable email domains are blocked.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Password (Bcrypt Encrypted)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a password (min 6 chars)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={loading || isTempEmailClient}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
              >
                {loading
                  ? "Sending Verification OTP to Email..."
                  : "Send Verification OTP to Email"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifySignupOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Enter 6-Digit OTP from Your Email Inbox
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder="••••••"
                  autoFocus
                  className="w-full px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-800 text-center font-mono text-xl tracking-[0.4em] text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={loading || otp.length !== 6}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
              >
                {loading
                  ? "Verifying OTP & Logging In..."
                  : "Verify OTP & Complete Sign Up"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep("details");
                  setOtp("");
                  setError(null);
                  setInfoMessage(null);
                }}
                className="w-full py-2 text-xs text-slate-400 hover:text-white"
              >
                ← Back to edit signup details or resend OTP
              </button>
            </form>
          )}

          <div className="mt-5 text-center text-xs text-slate-400">
            Already signed up and verified?{" "}
            <Link href="/login" className="text-indigo-400 hover:text-indigo-300 font-semibold">
              Sign In with Email &amp; Password
            </Link>
          </div>

          <div className="mt-6 pt-6 border-t border-slate-800">
            <button
              type="button"
              disabled
              title="Google OAuth integration will be enabled in a future release"
              className="w-full py-2.5 px-4 rounded-xl bg-slate-950 border border-slate-800 text-slate-500 text-xs font-medium flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <span>G</span>
              <span>Connect with Google (Coming Soon)</span>
            </button>
          </div>
        </div>
      </main>

      <footer className="py-5 text-center text-xs text-slate-600">
        Protected by Anti-Temp-Mail Filter &amp; Bcrypt Hashing • Session Cookie Expires After 3 Days
      </footer>
    </div>
  );
}
