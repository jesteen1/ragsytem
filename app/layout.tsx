import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VectorPulse AI — Multi-Tenant Company RAG & Token Platform",
  description:
    "Connect Next.js, FastAPI, LangChain, and MongoDB Vector Search with per-company API credentials and real-time token usage tracking.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-slate-950 text-slate-100 font-sans">
        {children}
      </body>
    </html>
  );
}
