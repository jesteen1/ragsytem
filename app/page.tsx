import Link from "next/link";

export default function IntroductionPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white shadow-lg shadow-indigo-600/30 shrink-0">
              VP
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2 min-w-0">
              <span className="font-semibold text-base sm:text-lg tracking-tight text-white truncate">
                VectorPulse
              </span>
              <span className="text-[10px] sm:text-xs px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 w-fit truncate">
                LangChain + MongoDB RAG
              </span>
            </div>
          </div>

          <nav className="flex items-center gap-2 sm:gap-4 shrink-0">
            <Link
              href="/login"
              className="text-xs sm:text-sm font-medium text-slate-300 hover:text-white transition-colors px-1.5 py-1"
            >
              Sign In
            </Link>
            <Link
              href="/signup"
              className="text-xs sm:text-sm font-medium px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors shadow-md shadow-indigo-600/20 whitespace-nowrap"
            >
              Sign Up →
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 sm:pt-20 pb-12 sm:pb-16 text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-[11px] sm:text-xs text-indigo-300 mb-6 max-w-full text-center">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="text-left sm:text-center leading-snug">Multi-Tenant Company RAG API • Automatic Token Metering • Email OTP Security</span>
          </div>

          <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-white max-w-4xl mx-auto leading-tight">
            Build Your Company&apos;s Private{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-cyan-400">
              MongoDB Vector Search
            </span>{" "}
            &amp; LangChain RAG API
          </h1>

          <p className="mt-6 text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
            Verify your business email via OTP, receive your auto-generated{" "}
            <code className="text-indigo-300 bg-slate-900 px-1.5 py-0.5 rounded">
              company_id
            </code>
            , upload PDF/TXT/MD documents vectorized by LangChain, and track every prompt,
            completion, and embedding token in a dedicated MongoDB usage collection for your company.
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/signup"
              className="px-6 py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm shadow-lg shadow-indigo-600/25 transition-all"
            >
              Sign Up with Email OTP
            </Link>
            <Link
              href="/login"
              className="px-6 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 font-semibold text-sm transition-all"
            >
              Sign In with Email &amp; Password
            </Link>
          </div>
        </section>

        {/* 4-Step Architecture Flow */}
        <section className="max-w-6xl mx-auto px-6 py-12">
          <h2 className="text-xl font-semibold text-white text-center mb-8">
            How the Platform Works
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800">
              <div className="text-xs font-mono text-indigo-400 mb-2">STEP 01 • JS API AUTH</div>
              <h3 className="text-base font-semibold text-white mb-2">
                Email OTP &amp; Anti-Temp-Mail
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Blocks disposable email domains, verifies ownership with a 6-digit OTP, creates your{" "}
                <code className="text-slate-200">company_id</code> in the{" "}
                <code className="text-slate-200">users</code> collection, and sets a 3-day session cookie.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800">
              <div className="text-xs font-mono text-cyan-400 mb-2">STEP 02 • COMPANY API</div>
              <h3 className="text-base font-semibold text-white mb-2">
                Dedicated Company Credentials
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Activate your Company RAG API with your password. Every document vector and query is
                strictly isolated in MongoDB by your <code className="text-slate-200">company_id</code>{" "}
                and password.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800">
              <div className="text-xs font-mono text-emerald-400 mb-2">STEP 03 • LANGCHAIN INGEST</div>
              <h3 className="text-base font-semibold text-white mb-2">
                File Conversion &amp; Vector Search
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Upload <code className="text-slate-200">.pdf</code>,{" "}
                <code className="text-slate-200">.txt</code>, or{" "}
                <code className="text-slate-200">.md</code> files to Python{" "}
                <code className="text-slate-200">POST /ingest</code>. Split with LangChain{" "}
                <code className="text-slate-200">RecursiveCharacterTextSplitter</code> and stored in MongoDB.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800">
              <div className="text-xs font-mono text-amber-400 mb-2">STEP 04 • TOKEN TELEMETRY</div>
              <h3 className="text-base font-semibold text-white mb-2">
                Per-Company Usage Collection
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Every <code className="text-slate-200">/chat</code> and{" "}
                <code className="text-slate-200">/ingest</code> request reports exact token counts and saves
                usage status into your dedicated{" "}
                <code className="text-slate-200">&lt;company_name&gt;_usage</code> collection.
              </p>
            </div>
          </div>
        </section>

        {/* Separated Folder Architecture Card */}
        <section className="max-w-6xl mx-auto px-6 py-10">
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-8">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
              <div>
                <span className="text-xs font-mono uppercase tracking-wider text-indigo-400">
                  Separated API Architecture
                </span>
                <h3 className="text-2xl font-bold text-white mt-2">
                  Dedicated JS API (`api/js`) &amp; Python FastAPI (`api/py`)
                </h3>
                <p className="text-sm text-slate-400 mt-3 leading-relaxed">
                  Authentication, anti-temp-mail filtering, 6-digit OTP verification, and 3-day HTTP-only
                  cookies are handled by the JavaScript API. File parsing, LangChain chunking, MongoDB
                  Atlas Vector Search, local Qwen2.5-3B LLM generation, and token metering run in Python FastAPI.
                </p>
                <div className="mt-6">
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-400 hover:text-indigo-300"
                  >
                    Verify your email to unlock your Company RAG Dashboard →
                  </Link>
                </div>
              </div>

              <div className="rounded-xl bg-slate-950 border border-slate-800 p-5 font-mono text-xs text-slate-300 space-y-2">
                <div className="text-slate-500"># Shared Env (React + Python + Vercel)</div>
                <div className="text-emerald-400">/workspace/token-project/aiservice/.env</div>
                <div className="pt-2 text-slate-500"># JavaScript Auth &amp; Proxy Layer</div>
                <div className="text-cyan-400">/workspace/token-project/api/js/</div>
                <div className="pl-4 text-slate-400">├── POST /api/auth/send-otp (blocks temp-mail)</div>
                <div className="pl-4 text-slate-400">├── POST /api/auth/verify-otp (creates company_id + 3d cookie)</div>
                <div className="pl-4 text-slate-400">├── POST /api/upload ──► Python POST /ingest</div>
                <div className="pl-4 text-slate-400">└── POST /api/chat   ──► Python POST /chat</div>
                <div className="pt-2 text-slate-500"># Python FastAPI + LangChain + MongoDB Vector Search</div>
                <div className="text-indigo-400">/workspace/token-project/api/py/</div>
                <div className="pl-4 text-slate-400">├── POST /company/create-api</div>
                <div className="pl-4 text-slate-400">├── POST /company/dashboard</div>
                <div className="pl-4 text-slate-400">├── POST /ingest (LangChain TextSplitter + Vector Store)</div>
                <div className="pl-4 text-slate-400">└── POST /chat   (Vector Search + Token Logger)</div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        VectorPulse Multi-Tenant Company RAG Platform • Next.js + FastAPI + LangChain + MongoDB Vector Search
      </footer>
    </div>
  );
}
