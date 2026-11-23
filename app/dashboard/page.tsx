"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface AuthUser {
  email: string;
  company_id: string;
  company_name: string;
  usage_collection: string;
  api_created: boolean;
  exp?: number;
}

interface TokensUsed {
  ingest_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

interface PersonalApiKeyItem {
  key_id: string;
  key_name: string;
  api_key: string;
  api_key_preview: string;
  company_id: string;
  company_name: string;
  status: "ACTIVE" | "REVOKED";
  requests_count: number;
  tokens_used: TokensUsed;
  created_at: string;
  last_used_at: string | null;
}

interface UsageLogItem {
  company_id: string;
  company_name: string;
  usage_collection: string;
  api_key_name?: string;
  api_key_preview?: string;
  endpoint: string;
  request_type: string;
  input_summary: string;
  ingest_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  request_total_tokens: number;
  cumulative_tokens_used: number;
  token_limit: number;
  remaining_tokens: number;
  usage_status: string;
  timestamp: string;
}

interface CompanyDocumentItem {
  source: string;
  chunks: number;
}

interface DashboardState {
  api_created: boolean;
  company_id: string;
  company_name: string;
  usage_collection: string;
  api_status: string;
  token_limit: number;
  tokens_used: TokensUsed;
  remaining_tokens: number;
  api_keys: PersonalApiKeyItem[];
  usage_logs: UsageLogItem[];
  documents: CompanyDocumentItem[];
  total_detected_chunks?: number;
}

interface ChatMessageItem {
  role: "user" | "assistant";
  content: string;
  sources?: Array<{ source: string; chunk: number; text: string; score: number }>;
  token_usage?: {
    api_key_name?: string;
    api_key_preview?: string;
    prompt_tokens: number;
    completion_tokens: number;
    request_total_tokens: number;
    cumulative_tokens_used: number;
    token_limit: number;
    remaining_tokens: number;
    usage_collection: string;
    usage_status: string;
  };
}

function getAuthHeaders(extraHeaders: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("vp_session_token");
    if (token) {
      headers["x-session-token"] = token;
    }
  }
  return headers;
}

export default function CompanyDashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [cookieExpiresAt, setCookieExpiresAt] = useState<string>("");
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);

  // Personal API Key creation & display state
  const [newKeyName, setNewKeyName] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [selectedApiKey, setSelectedApiKey] = useState<string>("");
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [keyBanner, setKeyBanner] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  // Company API Credentials state
  const [companyName, setCompanyName] = useState("");
  const [apiPassword, setApiPassword] = useState("");
  const [creatingApi, setCreatingApi] = useState(false);
  const [apiBanner, setApiBanner] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  // File Upload & Progression state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadStage, setUploadStage] = useState<
    "idle" | "uploading" | "extracting" | "splitting" | "vectorizing" | "completed"
  >("idle");
  const [uploadResult, setUploadResult] = useState<any | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // RAG Chat state
  const [question, setQuestion] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<ChatMessageItem[]>([]);

  const loadDashboard = useCallback(async (companyId: string) => {
    const res = await fetch("/api/company/dashboard", {
      method: "POST",
      headers: getAuthHeaders({ "Content-Type": "application/json" }),
      credentials: "include",
      cache: "no-store",
      body: JSON.stringify({ company_id: companyId }),
    });
    if (res.ok) {
      const data: DashboardState = await res.json();
      setDashboard(data);
      if (data.company_name) {
        setCompanyName(data.company_name);
      }
      if (data.api_keys && data.api_keys.length > 0) {
        setSelectedApiKey((prev) => prev || data.api_keys[0].api_key);
      }
    }
  }, []);

  useEffect(() => {
    async function checkAuth() {
      try {
        const res = await fetch("/api/auth/me", {
          headers: getAuthHeaders(),
          credentials: "include",
          cache: "no-store",
        });
        if (!res.ok) {
          router.replace("/login");
          return;
        }
        const data = await res.json();
        setUser(data.user);
        setCompanyName(data.user.company_name || "");
        setCookieExpiresAt(data.cookie_expires_at || "");
        await loadDashboard(data.user.company_id);
      } catch {
        router.replace("/login");
      } finally {
        setLoadingAuth(false);
      }
    }
    checkAuth();
  }, [router, loadDashboard]);

  // Auto-refresh usage every 6 seconds so external API key calls update the dashboard live
  useEffect(() => {
    if (!user?.company_id) return;
    const timer = setInterval(() => {
      loadDashboard(user.company_id);
    }, 6000);
    return () => clearInterval(timer);
  }, [user?.company_id, loadDashboard]);

  async function handleLogout() {
    if (typeof window !== "undefined") {
      localStorage.removeItem("vp_session_token");
      localStorage.removeItem("vp_user");
      localStorage.removeItem("vp_cookie_exp");
    }
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    });
    router.replace("/login");
  }

  async function handleCreatePersonalKey(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setKeyError(null);
    setKeyBanner(null);
    setCreatingKey(true);

    try {
      const res = await fetch("/api/company/keys", {
        method: "POST",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "include",
        body: JSON.stringify({
          key_name: newKeyName.trim() || `${companyName || "Personal"} API Key`,
          company_name: companyName.trim() || user.company_name,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate API key.");
      }

      const created: PersonalApiKeyItem = data.api_key;
      setNewKeyName("");
      setSelectedApiKey(created.api_key);
      setRevealedKeys((prev) => ({ ...prev, [created.key_id]: true }));
      setKeyBanner(
        `Created new Personal API Key '${created.key_name}'. Any requests made with this key automatically update your token usage here.`
      );
      await loadDashboard(user.company_id);
    } catch (err: any) {
      setKeyError(err?.message || "Could not create API key.");
    } finally {
      setCreatingKey(false);
    }
  }

  async function handleDeletePersonalKey(keyId: string) {
    if (!user) return;
    try {
      const res = await fetch("/api/company/keys", {
        method: "DELETE",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "include",
        body: JSON.stringify({ key_id: keyId }),
      });
      if (res.ok) {
        await loadDashboard(user.company_id);
      }
    } catch {
      // ignore
    }
  }

  function handleCopyKey(keyId: string, rawKey: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(rawKey);
      setCopiedKeyId(keyId);
      setTimeout(() => setCopiedKeyId(null), 2000);
    }
  }

  async function handleCreateOrUpdateApi(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setApiError(null);
    setApiBanner(null);
    setCreatingApi(true);

    try {
      const res = await fetch("/api/company/create", {
        method: "POST",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "include",
        body: JSON.stringify({
          company_id: user.company_id,
          company_name: companyName.trim(),
          password: apiPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to activate Company API.");
      }

      setApiBanner(
        `Company RAG API credentials updated for '${companyName}' (${user.company_id}).`
      );
      await loadDashboard(user.company_id);
    } catch (err: any) {
      setApiError(err?.message || "Could not update Company API.");
    } finally {
      setCreatingApi(false);
    }
  }

  async function handleFileUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !selectedFile) return;
    setUploadError(null);
    setUploadResult(null);

    setUploading(true);
    setUploadProgress(5);
    setUploadStage("uploading");

    let stageTimer: ReturnType<typeof setInterval> | null = null;

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("company_id", user.company_id);
      if (apiPassword) {
        formData.append("password", apiPassword);
      }
      if (selectedApiKey) {
        formData.append("api_key", selectedApiKey);
      }
      formData.append("company_name", companyName.trim() || user.company_name);

      const data = await new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/upload", true);
        xhr.withCredentials = true;

        const authHeaders = getAuthHeaders(
          selectedApiKey ? { "x-api-key": selectedApiKey } : {}
        );
        for (const [k, v] of Object.entries(authHeaders)) {
          xhr.setRequestHeader(k, v);
        }

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const pct = Math.min(35, Math.max(8, Math.round((event.loaded / event.total) * 35)));
            setUploadProgress(pct);
          }
        };

        xhr.upload.onload = () => {
          setUploadProgress(40);
          setUploadStage("extracting");

          let currentPct = 40;
          stageTimer = setInterval(() => {
            currentPct = Math.min(94, currentPct + 6);
            setUploadProgress(currentPct);
            if (currentPct >= 40 && currentPct < 65) {
              setUploadStage("extracting");
            } else if (currentPct >= 65 && currentPct < 82) {
              setUploadStage("splitting");
            } else if (currentPct >= 82) {
              setUploadStage("vectorizing");
            }
          }, 220);
        };

        xhr.onload = () => {
          if (stageTimer) clearInterval(stageTimer);
          try {
            const parsed = JSON.parse(xhr.responseText || "{}");
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error || "File upload failed."));
            }
          } catch {
            reject(new Error("Invalid response from upload endpoint."));
          }
        };

        xhr.onerror = () => {
          if (stageTimer) clearInterval(stageTimer);
          reject(new Error("Network error while uploading file."));
        };

        xhr.send(formData);
      });

      setUploadProgress(100);
      setUploadStage("completed");
      setUploadResult(data);
      setSelectedFile(null);
      await loadDashboard(user.company_id);
    } catch (err: any) {
      if (stageTimer) clearInterval(stageTimer);
      setUploadStage("idle");
      setUploadProgress(0);
      setUploadError(err?.message || "Failed to convert and vectorize file.");
    } finally {
      setUploading(false);
    }
  }

  async function handleSendQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !question.trim()) return;
    setChatError(null);

    const userQ = question.trim();
    setQuestion("");
    setChatHistory((prev) => [...prev, { role: "user", content: userQ }]);
    setChatLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: getAuthHeaders({
          "Content-Type": "application/json",
          ...(selectedApiKey ? { "x-api-key": selectedApiKey } : {}),
        }),
        credentials: "include",
        body: JSON.stringify({
          company_id: user.company_id,
          password: apiPassword || undefined,
          api_key: selectedApiKey || undefined,
          question: userQ,
          top_k: 4,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "RAG query failed.");
      }

      setChatHistory((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.answer,
          sources: data.sources,
          token_usage: data.token_usage,
        },
      ]);
      await loadDashboard(user.company_id);
    } catch (err: any) {
      setChatError(err?.message || "Failed to query Company RAG API.");
    } finally {
      setChatLoading(false);
    }
  }

  async function handleDeleteDoc(source: string) {
    if (!user) return;
    try {
      const res = await fetch("/api/documents", {
        method: "DELETE",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "include",
        body: JSON.stringify({
          company_id: user.company_id,
          password: apiPassword,
          source,
        }),
      });
      if (res.ok) {
        await loadDashboard(user.company_id);
      }
    } catch {
      // ignore
    }
  }

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        Verifying 3-day session cookie &amp; loading Company RAG Dashboard...
      </div>
    );
  }

  if (!user) return null;

  const tokensUsed = dashboard?.tokens_used || {
    ingest_tokens: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
  };
  const tokenLimit = dashboard?.token_limit || 100000;
  const remainingTokens = dashboard?.remaining_tokens ?? tokenLimit;
  const usagePercent = Math.min(
    100,
    Number(((tokensUsed.total_tokens / Math.max(1, tokenLimit)) * 100).toFixed(2))
  );
  const usageCollectionName =
    dashboard?.usage_collection || user.usage_collection || `${user.company_id}_usage`;
  const apiKeys = dashboard?.api_keys || [];
  const activeKeyObj =
    apiKeys.find((k) => k.api_key === selectedApiKey) || apiKeys[0] || null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white">
                VP
              </div>
              <span className="font-semibold text-white">VectorPulse Dashboard</span>
            </Link>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-800 font-mono text-indigo-300">
              company_id: {user.company_id}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => loadDashboard(user.company_id)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-300 font-medium"
            >
              ↻ Sync Live Usage
            </button>
            <div className="hidden sm:block text-right">
              <div className="text-slate-200 font-medium">{user.email}</div>
              <div className="text-slate-500">
                3-Day Cookie Expires:{" "}
                {cookieExpiresAt ? new Date(cookieExpiresAt).toLocaleDateString() : "+3 days"}
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-6 py-8 space-y-8 flex-1">
        {/* Top Token Usage Overview Cards */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h1 className="text-2xl font-bold text-white">
                {companyName || user.company_name} — RAG API &amp; Token Usage Dashboard
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Every request using your Personal API Keys or Dashboard saves its token usage in
                MongoDB collection:{" "}
                <code className="text-emerald-300 bg-emerald-950/50 border border-emerald-800/50 px-1.5 py-0.5 rounded">
                  {usageCollectionName}
                </code>
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-mono px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                {apiKeys.length} Active API {apiKeys.length === 1 ? "Key" : "Keys"} •{" "}
                {dashboard?.total_detected_chunks || 0} MongoDB Vector Chunks
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">Total Tokens Used</div>
              <div className="text-2xl font-bold text-white mt-1 font-mono">
                {tokensUsed.total_tokens.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                of {tokenLimit.toLocaleString()} quota ({usagePercent}%)
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-indigo-500 rounded-full"
                  style={{ width: `${Math.max(2, usagePercent)}%` }}
                />
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">Embedding (Ingest) Tokens</div>
              <div className="text-2xl font-bold text-cyan-400 mt-1 font-mono">
                {tokensUsed.ingest_tokens.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                LangChain TextSplitter chunks
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">Chat Prompt Tokens</div>
              <div className="text-2xl font-bold text-amber-400 mt-1 font-mono">
                {tokensUsed.prompt_tokens.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Questions + retrieved vectors
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">Chat Completion Tokens</div>
              <div className="text-2xl font-bold text-emerald-400 mt-1 font-mono">
                {tokensUsed.completion_tokens.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                RAG generated answers
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">Remaining Tokens</div>
              <div className="text-2xl font-bold text-indigo-300 mt-1 font-mono">
                {remainingTokens.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 truncate">
                Col: {usageCollectionName}
              </div>
            </div>
          </div>
        </section>

        {/* Personal API Keys Manager & Per-Key Token Usage Table */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-xs font-mono uppercase text-indigo-400">
                PERSONAL &amp; APP API KEYS • LIVE PER-KEY TOKEN TRACKING
              </span>
              <h2 className="text-lg font-semibold text-white mt-0.5">
                Your Created API Keys ({apiKeys.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Use these API keys in your personal scripts, apps, or cURL requests (via{" "}
                <code className="text-indigo-300">x-api-key</code> header or{" "}
                <code className="text-indigo-300">api_key</code> field). Every request automatically
                updates the key&apos;s usage count and your dashboard token totals below.
              </p>
            </div>

            <form onSubmit={handleCreatePersonalKey} className="flex items-center gap-2">
              <input
                type="text"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Key Name (e.g. My Personal Bot)"
                className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500 w-56"
              />
              <button
                type="submit"
                disabled={creatingKey}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs transition-colors whitespace-nowrap"
              >
                {creatingKey ? "Generating..." : "+ Create Personal API Key"}
              </button>
            </form>
          </div>

          {keyBanner && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              {keyBanner}
            </div>
          )}
          {keyError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {keyError}
            </div>
          )}

          {/* List of Created Personal API Keys & Their Individual Token Usage */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px]">
                  <th className="py-2.5 pr-4">Key Name</th>
                  <th className="py-2.5 pr-4">API Key (Click Copy for External Apps)</th>
                  <th className="py-2.5 pr-4 text-right">Requests</th>
                  <th className="py-2.5 pr-4 text-right">Ingest Tokens</th>
                  <th className="py-2.5 pr-4 text-right">Prompt Tokens</th>
                  <th className="py-2.5 pr-4 text-right">Completion Tokens</th>
                  <th className="py-2.5 pr-4 text-right">Total Key Tokens</th>
                  <th className="py-2.5 pr-4">Last Used</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {apiKeys.map((k) => {
                  const isRevealed = Boolean(revealedKeys[k.key_id]);
                  const isSelected = selectedApiKey === k.api_key;
                  const kTokens = k.tokens_used || {
                    ingest_tokens: 0,
                    prompt_tokens: 0,
                    completion_tokens: 0,
                    total_tokens: 0,
                  };
                  return (
                    <tr
                      key={k.key_id}
                      className={`hover:bg-slate-950/60 ${
                        isSelected ? "bg-indigo-950/20" : ""
                      }`}
                    >
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-white flex items-center gap-2">
                          <span>{k.key_name}</span>
                          {isSelected && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-mono">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          company_id: {k.company_id}
                        </div>
                      </td>

                      <td className="py-3 pr-4 font-mono">
                        <div className="flex items-center gap-2">
                          <code className="px-2.5 py-1 rounded bg-slate-950 border border-slate-800 text-indigo-300 text-[11px]">
                            {isRevealed ? k.api_key : k.api_key_preview}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedKeys((prev) => ({
                                ...prev,
                                [k.key_id]: !prev[k.key_id],
                              }))
                            }
                            className="text-[11px] text-slate-400 hover:text-white px-2 py-1 rounded bg-slate-800/70"
                          >
                            {isRevealed ? "Hide" : "Show"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyKey(k.key_id, k.api_key)}
                            className="text-[11px] text-emerald-300 hover:text-emerald-200 px-2.5 py-1 rounded bg-emerald-500/10 border border-emerald-500/30"
                          >
                            {copiedKeyId === k.key_id ? "✓ Copied" : "Copy Key"}
                          </button>
                        </div>
                      </td>

                      <td className="py-3 pr-4 text-right font-mono text-white font-semibold">
                        {(k.requests_count || 0).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-cyan-300">
                        {(kTokens.ingest_tokens || 0).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-amber-300">
                        {(kTokens.prompt_tokens || 0).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-emerald-300">
                        {(kTokens.completion_tokens || 0).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-sm font-bold text-white">
                        {(kTokens.total_tokens || 0).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-slate-400">
                        {k.last_used_at
                          ? new Date(k.last_used_at).toLocaleTimeString()
                          : "Never"}
                      </td>
                      <td className="py-3 text-right space-x-2 whitespace-nowrap">
                        {!isSelected && (
                          <button
                            type="button"
                            onClick={() => setSelectedApiKey(k.api_key)}
                            className="text-[11px] text-indigo-400 hover:text-indigo-300"
                          >
                            Select
                          </button>
                        )}
                        {apiKeys.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeletePersonalKey(k.key_id)}
                            className="text-[11px] text-rose-400 hover:text-rose-300"
                          >
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Copyable Personal Use Snippet */}
          {activeKeyObj && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-slate-400">
                  USE YOUR API KEY IN YOUR PERSONAL APP / TERMINAL (AUTO-UPDATES USAGE IN THIS APP):
                </span>
                <span className="font-mono text-[11px] text-indigo-400">
                  Selected Key: {activeKeyObj.key_name}
                </span>
              </div>
              <pre className="font-mono text-[11px] text-emerald-300 overflow-x-auto whitespace-pre-wrap">
{`curl -X POST http://localhost:3000/api/chat \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${activeKeyObj.api_key}" \\
  -d '{"question": "Summarize my company documents"}'`}
              </pre>
            </div>
          )}
        </section>

        {/* Step 2 & Step 3: File Upload (LangChain Vectorization) + RAG Chat Playground */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-6">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6">
              <span className="text-xs font-mono uppercase text-cyan-400">
                FILE VECTORIZATION • POST /api/upload → PYTHON /ingest
              </span>
              <h3 className="text-base font-semibold text-white mt-1">
                Upload File &amp; Convert to MongoDB Vectors
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Accepts <code className="text-slate-200">.pdf</code>,{" "}
                <code className="text-slate-200">.txt</code>, and{" "}
                <code className="text-slate-200">.md</code>. Extracts readable text, splits via
                LangChain <code className="text-slate-200">RecursiveCharacterTextSplitter</code>,
                stores vectors in MongoDB tagged with{" "}
                <code className="text-indigo-300">{user.company_id}</code>, and updates token usage for
                key <code className="text-emerald-300">{activeKeyObj?.key_name || "Default Key"}</code>.
              </p>

              {uploadError && (
                <div className="mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {uploadError}
                </div>
              )}

              {(uploading || uploadStage === "completed") && (
                <div className="mt-4 p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-cyan-300">
                      {uploadStage === "uploading" && "Stage 1/4: Uploading file & verifying API key..."}
                      {uploadStage === "extracting" && "Stage 2/4: Converting PDF / Document to text..."}
                      {uploadStage === "splitting" && "Stage 3/4: Splitting text with LangChain TextSplitter..."}
                      {uploadStage === "vectorizing" && "Stage 4/4: Embedding & saving vectors to MongoDB..."}
                      {uploadStage === "completed" && "✓ Conversion & MongoDB Vector Storage Complete!"}
                    </span>
                    <span className="font-mono font-bold text-white">{uploadProgress}%</span>
                  </div>

                  <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 rounded-full ${
                        uploadStage === "completed" ? "bg-emerald-500" : "bg-cyan-500"
                      }`}
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono pt-1">
                    <div
                      className={
                        uploadProgress >= 10 ? "text-emerald-400" : "text-slate-500"
                      }
                    >
                      {uploadProgress >= 35 ? "✓" : "●"} 1. Upload &amp; Auth
                    </div>
                    <div
                      className={
                        uploadProgress >= 40 ? "text-emerald-400" : "text-slate-500"
                      }
                    >
                      {uploadProgress >= 65 ? "✓" : uploadProgress >= 40 ? "●" : "○"} 2. Convert PDF/Text
                    </div>
                    <div
                      className={
                        uploadProgress >= 65 ? "text-emerald-400" : "text-slate-500"
                      }
                    >
                      {uploadProgress >= 82 ? "✓" : uploadProgress >= 65 ? "●" : "○"} 3. LangChain Split
                    </div>
                    <div
                      className={
                        uploadProgress >= 82 ? "text-emerald-400" : "text-slate-500"
                      }
                    >
                      {uploadProgress === 100 ? "✓" : uploadProgress >= 82 ? "●" : "○"} 4. MongoDB Vector DB
                    </div>
                  </div>
                </div>
              )}

              {uploadResult && (
                <div className="mt-4 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 space-y-1">
                  <div className="font-semibold text-emerald-300">
                    ✓ Stored in MongoDB: {uploadResult.filename} ({uploadResult.chunks_stored} vector chunks)
                  </div>
                  <div>
                    Ingest Tokens Used:{" "}
                    <strong className="font-mono">
                      {uploadResult.token_usage?.ingest_tokens}
                    </strong>{" "}
                    | Cumulative Company Tokens:{" "}
                    <strong className="font-mono">
                      {uploadResult.token_usage?.cumulative_tokens_used}
                    </strong>
                  </div>
                </div>
              )}

              <form onSubmit={handleFileUpload} className="mt-4 space-y-4">
                <div>
                  <input
                    type="file"
                    accept=".pdf,.txt,.md"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-800 file:text-indigo-300 hover:file:bg-slate-700"
                  />
                </div>

                <button
                  type="submit"
                  disabled={uploading || !selectedFile}
                  className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold text-xs transition-colors"
                >
                  {uploading
                    ? "Converting, Splitting & Storing Vectors in MongoDB..."
                    : "Upload & Vectorize File (POST /api/upload → /ingest)"}
                </button>
              </form>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">
                  Auto-Detected MongoDB Vector Files ({dashboard?.documents?.length || 0})
                </h3>
                <span className="text-[11px] font-mono text-emerald-400">
                  {dashboard?.total_detected_chunks || 0} total chunks
                </span>
              </div>
              {!dashboard?.documents?.length ? (
                <p className="text-xs text-slate-500">
                  No documents vectorized yet for {user.company_id}. Upload a .pdf, .txt, or .md file above.
                </p>
              ) : (
                <ul className="space-y-2">
                  {dashboard.documents.map((doc) => (
                    <li
                      key={doc.source}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                    >
                      <div>
                        <span className="font-medium text-slate-200">{doc.source}</span>
                        <span className="ml-2 text-emerald-400 font-mono">
                          ({doc.chunks} chunks in MongoDB)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteDoc(doc.source)}
                        className="text-rose-400 hover:text-rose-300 text-[11px]"
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 rounded-2xl bg-slate-900 border border-slate-800 p-6 flex flex-col justify-between min-h-[480px]">
            <div>
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-4">
                <div>
                  <span className="text-xs font-mono uppercase text-emerald-400">
                    COMPANY RAG CHAT • POST /api/chat → PYTHON /chat
                  </span>
                  <h3 className="text-base font-semibold text-white mt-0.5">
                    Ask Questions Against Your MongoDB Chunks
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-indigo-300">
                  Key: {activeKeyObj?.key_name || "Default Key"}
                </span>
              </div>

              {chatError && (
                <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {chatError}
                </div>
              )}

              <div className="space-y-4 max-h-[340px] overflow-y-auto pr-1">
                {chatHistory.length === 0 ? (
                  <div className="text-center py-12 text-xs text-slate-500">
                    Your MongoDB chunks are automatically detected ({dashboard?.total_detected_chunks || 0}{" "}
                    chunks ready). Ask any question below — every response updates your{" "}
                    <strong className="text-indigo-300">
                      {activeKeyObj?.key_name || "Personal API Key"}
                    </strong>{" "}
                    token counter and saves to{" "}
                    <code className="text-emerald-400">{usageCollectionName}</code>.
                  </div>
                ) : (
                  chatHistory.map((msg, i) => (
                    <div
                      key={i}
                      className={`p-4 rounded-xl text-xs leading-relaxed ${
                        msg.role === "user"
                          ? "bg-indigo-600/20 border border-indigo-500/30 text-indigo-100 ml-8"
                          : "bg-slate-950 border border-slate-800 text-slate-200 mr-4"
                      }`}
                    >
                      <div className="font-semibold text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                        {msg.role === "user" ? "You" : `${companyName || user.company_id} RAG Assistant`}
                      </div>
                      <div className="whitespace-pre-wrap">{msg.content}</div>

                      {msg.token_usage && (
                        <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center gap-3 font-mono text-[11px] text-emerald-300">
                          <span>Prompt: {msg.token_usage.prompt_tokens} tok</span>
                          <span>Completion: {msg.token_usage.completion_tokens} tok</span>
                          <span>Request Total: {msg.token_usage.request_total_tokens} tok</span>
                          <span>
                            Cumulative: {msg.token_usage.cumulative_tokens_used} /{" "}
                            {msg.token_usage.token_limit}
                          </span>
                          {msg.token_usage.api_key_name && (
                            <span className="text-indigo-300">
                              Key: {msg.token_usage.api_key_name}
                            </span>
                          )}
                        </div>
                      )}

                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-800/60 text-[11px] text-slate-400">
                          <div className="font-medium text-slate-300 mb-1">
                            Retrieved MongoDB Vector Chunks ({msg.sources.length}):
                          </div>
                          <div className="space-y-1">
                            {msg.sources.map((s, idx) => (
                              <div key={idx} className="truncate">
                                [{idx + 1}] <span className="text-cyan-300">{s.source}</span> (chunk #
                                {s.chunk}, score: {s.score}) — {s.text.slice(0, 100)}...
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <form onSubmit={handleSendQuestion} className="mt-4 pt-4 border-t border-slate-800 flex gap-3">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a question against your auto-detected MongoDB chunks..."
                className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={chatLoading || !question.trim()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs transition-colors"
              >
                {chatLoading ? "Searching Vectors..." : "Send (/api/chat)"}
              </button>
            </form>
          </div>
        </div>

        {/* Separate Company Usage Collection Table (<company_name>_usage) */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <span className="text-xs font-mono uppercase text-amber-400">
                SEPARATE COMPANY USAGE COLLECTION IN MONGODB
              </span>
              <h3 className="text-base font-semibold text-white mt-0.5">
                Per-Request Token Usage Log — Collection:{" "}
                <code className="text-emerald-300 font-mono">{usageCollectionName}</code>
              </h3>
            </div>
            <span className="text-xs text-slate-400">
              {dashboard?.usage_logs?.length || 0} recorded API requests
            </span>
          </div>

          {!dashboard?.usage_logs?.length ? (
            <p className="text-xs text-slate-500 py-4">
              No requests logged in <code className="text-slate-400">{usageCollectionName}</code> yet.
              Use your Personal API Key or send a chat question above to see per-request token logs.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px]">
                    <th className="py-2.5 pr-4">Timestamp</th>
                    <th className="py-2.5 pr-4">API Key Used</th>
                    <th className="py-2.5 pr-4">Endpoint</th>
                    <th className="py-2.5 pr-4">Type</th>
                    <th className="py-2.5 pr-4">Summary</th>
                    <th className="py-2.5 pr-4 text-right">Ingest</th>
                    <th className="py-2.5 pr-4 text-right">Prompt</th>
                    <th className="py-2.5 pr-4 text-right">Completion</th>
                    <th className="py-2.5 pr-4 text-right">Req Total</th>
                    <th className="py-2.5 pr-4 text-right">Cumulative</th>
                    <th className="py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {dashboard.usage_logs.map((log, idx) => (
                    <tr key={idx} className="hover:bg-slate-950/50">
                      <td className="py-2.5 pr-4 font-mono text-slate-400">
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-indigo-300">
                        <div>{log.api_key_name || "Personal Key"}</div>
                        {log.api_key_preview && (
                          <div className="text-[10px] text-slate-500">{log.api_key_preview}</div>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-indigo-300">{log.endpoint}</td>
                      <td className="py-2.5 pr-4 font-mono text-cyan-300">{log.request_type}</td>
                      <td className="py-2.5 pr-4 text-slate-300 max-w-xs truncate">
                        {log.input_summary}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-slate-300">
                        {log.ingest_tokens}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-slate-300">
                        {log.prompt_tokens}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-slate-300">
                        {log.completion_tokens}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono font-semibold text-white">
                        {log.request_total_tokens}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-emerald-300">
                        {log.cumulative_tokens_used}
                      </td>
                      <td className="py-2.5 text-right font-mono text-emerald-400">
                        {log.usage_status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Complete API Structure & Developer Reference Guide for Users */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-6">
          <div>
            <span className="text-xs font-mono uppercase text-indigo-400">
              DEVELOPER REFERENCE • OUR COMPLETE API STRUCTURE &amp; VERCEL-READY LAYOUT
            </span>
            <h3 className="text-lg font-semibold text-white mt-0.5">
              API Endpoint Structure &amp; Request / Response Schema
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Use your Personal API Key (
              <code className="text-indigo-300">
                {activeKeyObj?.api_key_preview || "vp_live_..."}
              </code>
              ) and <code className="text-indigo-300">company_id: &quot;{user.company_id}&quot;</code>{" "}
              to call our endpoints from any external website, backend, or script. Every call
              automatically updates your key&apos;s token usage and logs to{" "}
              <code className="text-emerald-300">{usageCollectionName}</code>.
            </p>
          </div>

          {/* Endpoint Structure Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px]">
                  <th className="py-2.5 pr-4">Method</th>
                  <th className="py-2.5 pr-4">JS API Endpoint (Next.js / Vercel)</th>
                  <th className="py-2.5 pr-4">Python FastAPI Endpoint</th>
                  <th className="py-2.5 pr-4">Auth Header</th>
                  <th className="py-2.5">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                <tr>
                  <td className="py-2.5 pr-4 text-emerald-400 font-bold">POST</td>
                  <td className="py-2.5 pr-4 text-indigo-300">/api/chat</td>
                  <td className="py-2.5 pr-4 text-cyan-300">/chat</td>
                  <td className="py-2.5 pr-4 text-slate-300">x-api-key: vp_live_...</td>
                  <td className="py-2.5 text-slate-400 font-sans">
                    Searches your company&apos;s MongoDB vectors, returns the grounded RAG answer +
                    citations, and logs prompt &amp; completion tokens.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-cyan-400 font-bold">POST</td>
                  <td className="py-2.5 pr-4 text-indigo-300">/api/upload</td>
                  <td className="py-2.5 pr-4 text-cyan-300">/ingest</td>
                  <td className="py-2.5 pr-4 text-slate-300">x-api-key: vp_live_...</td>
                  <td className="py-2.5 text-slate-400 font-sans">
                    Multipart file upload (.pdf, .txt, .md). Extracts text, splits via LangChain{" "}
                    <code>RecursiveCharacterTextSplitter</code>, and stores vectors in MongoDB.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-amber-400 font-bold">GET / POST</td>
                  <td className="py-2.5 pr-4 text-indigo-300">/api/company/keys</td>
                  <td className="py-2.5 pr-4 text-slate-500">JS API Managed</td>
                  <td className="py-2.5 pr-4 text-slate-300">Session Cookie / Token</td>
                  <td className="py-2.5 text-slate-400 font-sans">
                    Lists or generates Personal API Keys and returns per-key token usage metrics.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-indigo-400 font-bold">POST</td>
                  <td className="py-2.5 pr-4 text-indigo-300">/api/company/dashboard</td>
                  <td className="py-2.5 pr-4 text-cyan-300">/company/dashboard</td>
                  <td className="py-2.5 pr-4 text-slate-300">Session Cookie / Token</td>
                  <td className="py-2.5 text-slate-400 font-sans">
                    Returns cumulative token counters, auto-detected MongoDB vector documents, and logs
                    from <code>{usageCollectionName}</code>.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Request & Response Structure Blocks */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="text-[11px] font-mono text-indigo-400 uppercase">
                1. Request Structure — POST /api/chat (JavaScript Fetch / Python)
              </div>
              <pre className="font-mono text-[11px] text-slate-300 overflow-x-auto whitespace-pre-wrap">
{`// POST /api/chat
const response = await fetch("http://localhost:3000/api/chat", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": "${activeKeyObj?.api_key || "vp_live_your_api_key"}"
  },
  body: JSON.stringify({
    company_id: "${user.company_id}",
    question: "What are the key points in our document?",
    top_k: 4
  })
});
const data = await response.json();`}
              </pre>
            </div>

            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="text-[11px] font-mono text-emerald-400 uppercase">
                2. Response JSON Structure (With Live Token Telemetry)
              </div>
              <pre className="font-mono text-[11px] text-emerald-300 overflow-x-auto whitespace-pre-wrap">
{`{
  "company_id": "${user.company_id}",
  "company_name": "${companyName || user.company_name}",
  "answer": "• Grounded answer synthesized from MongoDB chunks... [1]",
  "sources": [
    { "source": "document.pdf", "chunk": 0, "text": "...", "score": 0.92 }
  ],
  "token_usage": {
    "api_key_name": "${activeKeyObj?.key_name || "Default Personal Key"}",
    "prompt_tokens": 145,
    "completion_tokens": 58,
    "request_total_tokens": 203,
    "cumulative_tokens_used": ${tokensUsed.total_tokens || 203},
    "token_limit": ${tokenLimit},
    "remaining_tokens": ${remainingTokens},
    "usage_collection": "${usageCollectionName}",
    "usage_status": "ACTIVE"
  }
}`}
              </pre>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
