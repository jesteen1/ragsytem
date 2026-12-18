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
                VectorPulse AI
              </span>
              <span className="text-[10px] sm:text-xs px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 w-fit truncate">
                Smart Business Support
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
              Get Started →
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-16 sm:pt-24 pb-12 sm:pb-20 text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-[11px] sm:text-xs text-indigo-300 mb-6">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            24/7 Intelligent Customer Care for Growing Businesses
          </div>

          <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-white max-w-4xl mx-auto leading-tight">
            Elevate Your Business With{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-cyan-400">
              AI Customer Support
            </span>
          </h1>

          <p className="mt-6 text-base sm:text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
            VectorPulse empowers business professionals to deliver instant, accurate, and personalized customer care around the clock. Resolve customer inquiries instantly and grow your business effortlessly.
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/signup"
              className="px-6 py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm shadow-lg shadow-indigo-600/25 transition-all"
            >
              Start Free Trial
            </Link>
            <Link
              href="/login"
              className="px-6 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 font-semibold text-sm transition-all"
            >
              Business Sign In
            </Link>
          </div>
        </section>

        {/* Features / Value Proposition */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <h2 className="text-xl font-semibold text-white text-center mb-8">
            Why Businesses Choose VectorPulse AI
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800">
              <div className="text-xs font-mono text-indigo-400 mb-2">INSTANT ANSWERS</div>
              <h3 className="text-base font-semibold text-white mb-2">
                24/7 Customer Care
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Never miss a customer inquiry. Our AI assistant handles common questions, product details, and support requests instantly, day or night.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800">
              <div className="text-xs font-mono text-cyan-400 mb-2">SMART ASSISTANCE</div>
              <h3 className="text-base font-semibold text-white mb-2">
                Tailored for Business People
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Designed for entrepreneurs and support teams. Upload your business guides or FAQs, and let AI provide professional, accurate answers to your clients.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800">
              <div className="text-xs font-mono text-emerald-400 mb-2">EFFORTLESS GROWTH</div>
              <h3 className="text-base font-semibold text-white mb-2">
                Scale Your Support
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Focus on growing your business while our intelligent assistant takes care of routine customer care, reducing response times to zero.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        VectorPulse AI Customer Care • Empowering Businesses Worldwide
      </footer>
    </div>
  );
}
