"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        cache: "no-store",
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Invalid email or password.");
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
      setError(err?.message || "Sign in failed.");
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
            href="/signup"
            className="text-indigo-400 hover:text-indigo-300 font-medium transition-colors"
          >
            New company? Sign Up →
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-8 shadow-2xl">
          <div className="mb-6">
            <span className="text-xs font-mono uppercase tracking-wider text-indigo-400">
              Company Login • Bcrypt Authentication • 3-Day Session Cookie
            </span>
            <h1 className="text-2xl font-bold text-white mt-1">
              Sign In to Your Account
            </h1>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              Enter your verified email address and password to access your Company RAG API and
              Token Usage Dashboard.
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email ID
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="founder@yourcompany.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
            >
              {loading ? "Verifying Credentials..." : "Sign In to Dashboard"}
            </button>
          </form>

          <div className="mt-5 text-center text-xs text-slate-400">
            Don&apos;t have a company account yet?{" "}
            <Link href="/signup" className="text-indigo-400 hover:text-indigo-300 font-semibold">
              Sign Up &amp; Verify Email OTP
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
        Bcrypt Password Verification • Session Cookie Expires Automatically After 3 Days
      </footer>
    </div>
  );
}
