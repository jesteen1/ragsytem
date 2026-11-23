import crypto from "node:crypto";
import { hashPasswordBcrypt, verifyPasswordBcrypt } from "./bcrypt.ts";
import {
  deleteManyInCollection,
  findManyInCollection,
  findOneInCollection,
  insertOneInCollection,
  listCollectionNamesInDb,
  upsertOneInCollection,
} from "./db.ts";
import { sanitizeCompanyUsageCollection } from "./auth.ts";
import {
  cleanExtractedText,
  extractTextFromPdfBuffer,
  isBinaryPdfGarbage,
} from "./pdfParser.ts";

/**
 * JS API Client (`api/js/client.ts`) connecting the React/Next.js frontend to the Python FastAPI backend (`api/py`).
 * Supports Personal / Company API Keys (`api_keys` collection), tracks per-key token usage and cumulative
 * company token usage in real time, and auto-detects existing chunks in MongoDB.
 */

const PYTHON_API_URL = (process.env.PYTHON_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const COMPANIES_COLLECTION = process.env.MONGODB_COMPANIES_COLLECTION || "companies";
const USERS_COLLECTION = process.env.MONGODB_USERS_COLLECTION || "users";
const VECTORS_COLLECTION = process.env.MONGODB_VECTOR_COLLECTION || "vector_documents";
const API_KEYS_COLLECTION = process.env.MONGODB_API_KEYS_COLLECTION || "api_keys";
const DEFAULT_TOKEN_LIMIT = Number(process.env.DEFAULT_COMPANY_TOKEN_LIMIT || "100000");
const CHUNK_SIZE = Number(process.env.CHUNK_SIZE || "800");
const CHUNK_OVERLAP = Number(process.env.CHUNK_OVERLAP || "150");

const STOP_WORDS = new Set([
  "the", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had",
  "do", "does", "did", "will", "would", "shall", "should", "can", "could", "may",
  "might", "must", "a", "an", "and", "or", "but", "if", "then", "else", "when",
  "where", "why", "how", "what", "which", "who", "whom", "whose", "this", "that",
  "these", "those", "am", "in", "on", "at", "to", "for", "of", "with", "by",
  "from", "up", "about", "into", "over", "after", "under", "again", "further",
  "once", "here", "there", "all", "any", "both", "each", "few", "more", "most",
  "other", "some", "such", "no", "nor", "not", "only", "own", "same", "so",
  "than", "too", "very", "tell", "me", "please", "give", "explain", "describe",
]);

export interface PersonalApiKeyRecord {
  key_id: string;
  key_name: string;
  api_key: string;
  api_key_preview: string;
  company_id: string;
  company_name: string;
  owner_email: string;
  status: "ACTIVE" | "REVOKED";
  requests_count: number;
  tokens_used: {
    ingest_tokens: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  created_at: string;
  last_used_at: string | null;
}

async function verifyCompanyPasswordAny(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  if (storedHash.startsWith("$2")) {
    return await verifyPasswordBcrypt(password, storedHash);
  }
  if (storedHash.includes("$")) {
    const [salt, hex] = storedHash.split("$", 2);
    const dk = crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
    return dk === hex;
  }
  return false;
}

function estimateTokens(text: string): number {
  if (!text) return 0;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.max(Math.ceil(text.length / 4), Math.ceil(words * 1.33)));
}

function splitTextRecursive(
  text: string,
  chunkSize = CHUNK_SIZE,
  chunkOverlap = CHUNK_OVERLAP
): string[] {
  const clean = cleanExtractedText(text).replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) return [clean];

  const chunks: string[] = [];
  const step = Math.max(1, chunkSize - chunkOverlap);
  for (let start = 0; start < clean.length; start += step) {
    const slice = clean.slice(start, start + chunkSize).trim();
    if (slice) chunks.push(slice);
    if (start + chunkSize >= clean.length) break;
  }
  return chunks;
}

function maskApiKey(apiKey: string): string {
  if (!apiKey || apiKey.length < 14) return apiKey;
  return `${apiKey.slice(0, 10)}...${apiKey.slice(-6)}`;
}

/**
 * Generates a new Personal / Company API Key and stores it in the `api_keys` MongoDB collection.
 */
export async function createPersonalApiKey(params: {
  company_id: string;
  company_name: string;
  owner_email?: string;
  key_name: string;
}): Promise<PersonalApiKeyRecord> {
  const cleanName = (params.key_name || "Personal API Key").trim();
  const slug = (params.company_name || params.company_id || "app")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 8);
  const keyId = `key_${crypto.randomBytes(5).toString("hex")}`;
  const rawSecret = crypto.randomBytes(16).toString("hex");
  const apiKey = `vp_live_${slug || "org"}_${rawSecret}`;
  const now = new Date().toISOString();

  const record: PersonalApiKeyRecord = {
    key_id: keyId,
    key_name: cleanName,
    api_key: apiKey,
    api_key_preview: maskApiKey(apiKey),
    company_id: params.company_id,
    company_name: params.company_name || params.company_id,
    owner_email: params.owner_email || "",
    status: "ACTIVE",
    requests_count: 0,
    tokens_used: {
      ingest_tokens: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
    },
    created_at: now,
    last_used_at: null,
  };

  await insertOneInCollection(API_KEYS_COLLECTION, record);
  return record;
}

export async function listPersonalApiKeys(
  companyId: string
): Promise<PersonalApiKeyRecord[]> {
  const keys = await findManyInCollection(
    API_KEYS_COLLECTION,
    { company_id: companyId },
    "created_at",
    100
  );
  return keys as PersonalApiKeyRecord[];
}

export async function deletePersonalApiKey(params: {
  company_id: string;
  key_id: string;
}): Promise<{ deleted: number }> {
  const deleted = await deleteManyInCollection(API_KEYS_COLLECTION, {
    company_id: params.company_id,
    key_id: params.key_id,
  });
  return { deleted };
}

export async function resolveApiKeyRecord(
  apiKey: string | undefined
): Promise<PersonalApiKeyRecord | null> {
  if (!apiKey || !apiKey.trim()) return null;
  const doc = await findOneInCollection(API_KEYS_COLLECTION, {
    api_key: apiKey.trim(),
  });
  if (!doc || doc.status === "REVOKED") return null;
  return doc as PersonalApiKeyRecord;
}

function normalizeMongoChunkDoc(rawDoc: Record<string, any>) {
  const meta =
    rawDoc.metadata && typeof rawDoc.metadata === "object" ? rawDoc.metadata : {};
  const rawText = String(
    rawDoc.text ||
      rawDoc.page_content ||
      rawDoc.content ||
      rawDoc.chunk_text ||
      meta.text ||
      ""
  );
  const text = cleanExtractedText(rawText);
  const source = String(
    rawDoc.source ||
      rawDoc.filename ||
      rawDoc.file_name ||
      meta.source ||
      meta.filename ||
      "mongodb_document"
  );
  const chunk = Number(
    rawDoc.chunk ?? rawDoc.chunk_index ?? meta.chunk ?? meta.chunk_index ?? 0
  );
  const docCompanyId = String(rawDoc.company_id || meta.company_id || "");

  return {
    text,
    source,
    chunk: isNaN(chunk) ? 0 : chunk,
    company_id: docCompanyId,
    is_garbage: isBinaryPdfGarbage(rawText) || text.length < 3,
  };
}

async function autoDetectCompanyChunksInMongo(companyId: string) {
  const allDocs = await findManyInCollection(VECTORS_COLLECTION, {}, undefined, 3000);
  const normalized = allDocs
    .map(normalizeMongoChunkDoc)
    .filter((d) => !d.is_garbage);

  const companyMatched = normalized.filter((d) => d.company_id === companyId);
  if (companyMatched.length > 0) {
    return companyMatched;
  }
  if (normalized.length > 0) {
    return normalized;
  }

  const skipCols = new Set([
    VECTORS_COLLECTION,
    USERS_COLLECTION,
    COMPANIES_COLLECTION,
    API_KEYS_COLLECTION,
    "otp_verifications",
  ]);
  const colNames = await listCollectionNamesInDb();
  for (const colName of colNames) {
    if (skipCols.has(colName) || colName.endsWith("_usage") || colName.startsWith("system.")) {
      continue;
    }
    const colDocs = await findManyInCollection(colName, {}, undefined, 1000);
    const colNorm = colDocs
      .map(normalizeMongoChunkDoc)
      .filter((d) => !d.is_garbage && d.text.length >= 10);
    if (colNorm.length > 0) {
      normalized.push(...colNorm);
    }
  }

  const matchedInOther = normalized.filter((d) => d.company_id === companyId);
  return matchedInOther.length > 0 ? matchedInOther : normalized;
}

function synthesizeCleanAnswerFromChunks(
  question: string,
  topSources: Array<{ source: string; chunk: number; text: string; score: number }>
): string {
  if (topSources.length === 0) {
    return "No readable document chunks were found in MongoDB. Please upload a .pdf, .txt, or .md file first so it can be split and vectorized into MongoDB.";
  }

  const queryTerms = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  interface ScoredSentence {
    sentence: string;
    score: number;
    sourceIdx: number;
    sourceName: string;
    chunkNum: number;
  }

  const candidateSentences: ScoredSentence[] = [];

  topSources.forEach((src, sIdx) => {
    const cleanChunk = cleanExtractedText(src.text);
    const rawLines = cleanChunk
      .split(/(?<=[.?!])\s+|\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 12);

    for (const line of rawLines) {
      const lower = line.toLowerCase();
      let termHits = 0;
      let exactPhraseBonus = 0;

      for (const term of queryTerms) {
        if (lower.includes(term)) {
          termHits += 1;
          const wordRegex = new RegExp(`\\b${term}\\b`, "i");
          if (wordRegex.test(line)) {
            termHits += 0.6;
          }
        }
      }

      for (let i = 0; i < queryTerms.length - 1; i++) {
        const bigram = `${queryTerms[i]} ${queryTerms[i + 1]}`;
        if (lower.includes(bigram)) {
          exactPhraseBonus += 2.0;
        }
      }

      const totalScore = termHits + exactPhraseBonus + src.score * 0.5;
      candidateSentences.push({
        sentence: line,
        score: totalScore,
        sourceIdx: sIdx + 1,
        sourceName: src.source,
        chunkNum: src.chunk,
      });
    }
  });

  candidateSentences.sort((a, b) => b.score - a.score);

  const selected: ScoredSentence[] = [];
  const seenNormalized = new Set<string>();

  for (const item of candidateSentences) {
    const norm = item.sentence.toLowerCase().replace(/\s+/g, " ");
    if (seenNormalized.has(norm)) continue;
    seenNormalized.add(norm);
    selected.push(item);
    if (selected.length >= 4) break;
  }

  if (selected.length === 0) {
    const primary = topSources[0];
    return `${cleanExtractedText(primary.text).slice(0, 600)}\n\nSource: [1] ${primary.source} (chunk #${primary.chunk})`;
  }

  const answerBullets = selected.map(
    (s) => `• ${s.sentence} [${s.sourceIdx}]`
  );
  const uniqueCitations = Array.from(
    new Map(
      selected.map((s) => [
        `${s.sourceIdx}`,
        `[${s.sourceIdx}] ${s.sourceName} (chunk #${s.chunkNum})`,
      ])
    ).values()
  );

  return `${answerBullets.join("\n")}\n\nSources: ${uniqueCitations.join(" | ")}`;
}

/**
 * Updates token usage in:
 *   1. The specific Personal API Key record in `api_keys` (if called with an API key or default active key)
 *   2. The company's cumulative `tokens_used` in `companies`
 *   3. The company's separate `<company_name>_usage` MongoDB collection
 */
async function recordUsageInSeparateCompanyCollection(params: {
  company_id: string;
  company_name: string;
  endpoint: string;
  request_type: "FILE_INGEST" | "RAG_CHAT";
  input_summary: string;
  ingest_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  api_key?: string;
}) {
  const company = await findOneInCollection(COMPANIES_COLLECTION, {
    company_id: params.company_id,
  });
  const userDoc = await findOneInCollection(USERS_COLLECTION, {
    company_id: params.company_id,
  });
  const companyName =
    params.company_name ||
    (company?.company_name as string) ||
    (userDoc?.company_name as string) ||
    params.company_id;
  const usageCollection =
    (company?.usage_collection as string) ||
    (userDoc?.usage_collection as string) ||
    sanitizeCompanyUsageCollection(companyName, params.company_id);
  const tokenLimit = Number(company?.token_limit || DEFAULT_TOKEN_LIMIT);

  const prev = company?.tokens_used || {
    ingest_tokens: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
  };

  const reqTotal =
    params.ingest_tokens + params.prompt_tokens + params.completion_tokens;
  const newIngest = Number(prev.ingest_tokens || 0) + params.ingest_tokens;
  const newPrompt = Number(prev.prompt_tokens || 0) + params.prompt_tokens;
  const newCompletion =
    Number(prev.completion_tokens || 0) + params.completion_tokens;
  const newTotal = Number(prev.total_tokens || 0) + reqTotal;
  const remaining = Math.max(0, tokenLimit - newTotal);
  const usageStatus = remaining > 0 ? "ACTIVE" : "LIMIT_REACHED";
  const now = new Date().toISOString();

  await upsertOneInCollection(
    COMPANIES_COLLECTION,
    { company_id: params.company_id },
    {
      company_id: params.company_id,
      company_name: companyName,
      usage_collection: usageCollection,
      token_limit: tokenLimit,
      tokens_used: {
        ingest_tokens: newIngest,
        prompt_tokens: newPrompt,
        completion_tokens: newCompletion,
        total_tokens: newTotal,
      },
      api_status: usageStatus,
      updated_at: now,
    }
  );

  // Update the Personal API Key usage counter if an API key was provided (or if the company has an active personal key)
  let usedKeyDoc: PersonalApiKeyRecord | null = null;
  if (params.api_key) {
    usedKeyDoc = await resolveApiKeyRecord(params.api_key);
  }
  if (!usedKeyDoc) {
    const companyKeys = await listPersonalApiKeys(params.company_id);
    if (companyKeys.length > 0) {
      usedKeyDoc = companyKeys[0];
    }
  }

  let apiKeyName = "Dashboard Session";
  let apiKeyPreview = "session";

  if (usedKeyDoc) {
    apiKeyName = usedKeyDoc.key_name;
    apiKeyPreview = usedKeyDoc.api_key_preview || maskApiKey(usedKeyDoc.api_key);
    const prevKeyTokens = usedKeyDoc.tokens_used || {
      ingest_tokens: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
    };
    await upsertOneInCollection(
      API_KEYS_COLLECTION,
      { key_id: usedKeyDoc.key_id },
      {
        requests_count: Number(usedKeyDoc.requests_count || 0) + 1,
        tokens_used: {
          ingest_tokens: Number(prevKeyTokens.ingest_tokens || 0) + params.ingest_tokens,
          prompt_tokens: Number(prevKeyTokens.prompt_tokens || 0) + params.prompt_tokens,
          completion_tokens:
            Number(prevKeyTokens.completion_tokens || 0) + params.completion_tokens,
          total_tokens: Number(prevKeyTokens.total_tokens || 0) + reqTotal,
        },
        last_used_at: now,
      }
    );
  }

  const usageRecord = {
    company_id: params.company_id,
    company_name: companyName,
    usage_collection: usageCollection,
    api_key_name: apiKeyName,
    api_key_preview: apiKeyPreview,
    endpoint: params.endpoint,
    request_type: params.request_type,
    input_summary: params.input_summary.slice(0, 200),
    ingest_tokens: params.ingest_tokens,
    prompt_tokens: params.prompt_tokens,
    completion_tokens: params.completion_tokens,
    request_total_tokens: reqTotal,
    cumulative_tokens_used: newTotal,
    token_limit: tokenLimit,
    remaining_tokens: remaining,
    usage_status: usageStatus,
    timestamp: now,
  };

  await insertOneInCollection(usageCollection, usageRecord);
  return usageRecord;
}

export async function createCompanyApi(payload: {
  company_id: string;
  company_name: string;
  password: string;
  owner_email?: string;
  key_name?: string;
}) {
  const usageCol = sanitizeCompanyUsageCollection(
    payload.company_name,
    payload.company_id
  );
  const bcryptHash = await hashPasswordBcrypt(payload.password, 10);

  if (payload.owner_email) {
    await upsertOneInCollection(
      USERS_COLLECTION,
      { email: payload.owner_email.toLowerCase().trim() },
      {
        company_id: payload.company_id,
        company_name: payload.company_name,
        usage_collection: usageCol,
        api_created: true,
      }
    );
  }

  // Ensure the user also gets a Personal API Key created automatically if they don't have one yet
  const existingKeys = await listPersonalApiKeys(payload.company_id);
  let createdKey: PersonalApiKeyRecord | null = null;
  if (existingKeys.length === 0 || payload.key_name) {
    createdKey = await createPersonalApiKey({
      company_id: payload.company_id,
      company_name: payload.company_name,
      owner_email: payload.owner_email,
      key_name: payload.key_name || `${payload.company_name} Personal API Key`,
    });
  }

  try {
    const res = await fetch(`${PYTHON_API_URL}/company/create-api`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "Failed to create company API in Python service.");
    }
    return { ...data, api_key: createdKey };
  } catch (err: any) {
    if (
      err?.message &&
      !err.message.includes("fetch failed") &&
      !err.message.includes("ECONNREFUSED")
    ) {
      throw err;
    }

    const now = new Date().toISOString();
    const existing = await findOneInCollection(COMPANIES_COLLECTION, {
      company_id: payload.company_id,
    });
    const tokensUsed = existing?.tokens_used || {
      ingest_tokens: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
    };

    const companyDoc = await upsertOneInCollection(
      COMPANIES_COLLECTION,
      { company_id: payload.company_id },
      {
        company_id: payload.company_id,
        company_name: payload.company_name,
        owner_email: payload.owner_email || "",
        password_hash: bcryptHash,
        usage_collection: usageCol,
        token_limit: DEFAULT_TOKEN_LIMIT,
        tokens_used: tokensUsed,
        api_status: "ACTIVE",
        created_at: (existing?.created_at as string) || now,
        updated_at: now,
      }
    );
    const { password_hash: _ph, ...safeCompany } = companyDoc;
    return { status: "ok", company: safeCompany, api_key: createdKey };
  }
}

export async function fetchCompanyDashboard(companyId: string) {
  const company = await findOneInCollection(COMPANIES_COLLECTION, {
    company_id: companyId,
  });
  const userDoc = await findOneInCollection(USERS_COLLECTION, {
    company_id: companyId,
  });

  const companyName =
    (company?.company_name as string) ||
    (userDoc?.company_name as string) ||
    companyId;

  // Ensure at least one Personal API Key exists for this company so it's listed immediately
  let apiKeys = await listPersonalApiKeys(companyId);
  if (apiKeys.length === 0 && (company || userDoc)) {
    const defaultKey = await createPersonalApiKey({
      company_id: companyId,
      company_name: companyName,
      owner_email: (userDoc?.email as string) || (company?.owner_email as string) || "",
      key_name: `${companyName} Default Personal Key`,
    });
    apiKeys = [defaultKey];
  }

  // Automatically detect chunks already stored in MongoDB
  const detectedChunks = await autoDetectCompanyChunksInMongo(companyId);
  const docCounts: Record<string, number> = {};
  for (const vec of detectedChunks) {
    const src = vec.source || "document";
    docCounts[src] = (docCounts[src] || 0) + 1;
  }
  const documents = Object.entries(docCounts).map(([source, chunks]) => ({
    source,
    chunks,
  }));

  const usageCollection =
    (company?.usage_collection as string) ||
    (userDoc?.usage_collection as string) ||
    sanitizeCompanyUsageCollection(companyName, companyId);

  const tokensUsed = company?.tokens_used || {
    ingest_tokens: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
  };
  const tokenLimit = Number(company?.token_limit || DEFAULT_TOKEN_LIMIT);
  const remaining = Math.max(
    0,
    tokenLimit - Number(tokensUsed.total_tokens || 0)
  );

  const usageLogs = await findManyInCollection(
    usageCollection,
    { company_id: companyId },
    "timestamp",
    50
  );

  const isApiActive = Boolean(
    company || userDoc?.api_created || documents.length > 0 || apiKeys.length > 0
  );

  return {
    api_created: isApiActive,
    company_id: companyId,
    company_name: companyName,
    usage_collection: usageCollection,
    api_status: company?.api_status || (isApiActive ? "ACTIVE" : "NOT_CREATED"),
    token_limit: tokenLimit,
    tokens_used: tokensUsed,
    remaining_tokens: remaining,
    api_keys: apiKeys,
    usage_logs: usageLogs,
    documents,
    total_detected_chunks: detectedChunks.length,
    created_at: company?.created_at || userDoc?.created_at,
  };
}

export async function uploadCompanyFileToPython(
  formData: FormData,
  trustedSessionAuth = false,
  apiKey?: string
) {
  const file = formData.get("file") as File | null;
  let companyId = String(formData.get("company_id") || "").trim();
  const password = String(formData.get("password") || "");
  const companyNameInput = String(formData.get("company_name") || "").trim();
  const providedKey = apiKey || String(formData.get("api_key") || "").trim();

  // If an API key was passed, resolve company_id from the API key
  let keyDoc: PersonalApiKeyRecord | null = null;
  if (providedKey) {
    keyDoc = await resolveApiKeyRecord(providedKey);
    if (!keyDoc) {
      throw new Error("Invalid or revoked API key.");
    }
    companyId = keyDoc.company_id;
    trustedSessionAuth = true;
  }

  if (!file || !companyId) {
    throw new Error("file and company_id (or a valid api_key) are required.");
  }

  const filename = file.name || "document.txt";
  const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  if (![".pdf", ".txt", ".md"].includes(ext)) {
    throw new Error(
      `Unsupported file extension '${ext}'. Allowed formats: .pdf, .txt, .md`
    );
  }

  const company = await findOneInCollection(COMPANIES_COLLECTION, {
    company_id: companyId,
  });
  const userDoc = await findOneInCollection(USERS_COLLECTION, {
    company_id: companyId,
  });

  if (!trustedSessionAuth) {
    if (!password) {
      throw new Error("Company API password or x-api-key is required.");
    }
    const storedHash = String(company?.password_hash || userDoc?.password_hash || "");
    if (storedHash) {
      const ok = await verifyCompanyPasswordAny(password, storedHash);
      if (!ok) {
        throw new Error("Invalid company_id or password.");
      }
    }
  }

  let extractedText = "";
  if (ext === ".pdf") {
    const arrayBuf = await file.arrayBuffer();
    const pdfBuf = Buffer.from(arrayBuf);
    extractedText = extractTextFromPdfBuffer(pdfBuf);
    if (!extractedText || isBinaryPdfGarbage(extractedText)) {
      throw new Error(
        `Could not extract readable text from '${filename}'. Ensure the PDF contains selectable text (not a scanned image).`
      );
    }
  } else {
    const rawText = await file.text();
    extractedText = cleanExtractedText(rawText);
  }

  const chunks = splitTextRecursive(extractedText);
  if (chunks.length === 0) {
    throw new Error(`No readable text chunks could be extracted from '${filename}'.`);
  }

  await deleteManyInCollection(VECTORS_COLLECTION, {
    company_id: companyId,
    source: filename,
  });

  let totalIngestTokens = 0;
  const companyName =
    keyDoc?.company_name ||
    (company?.company_name as string) ||
    (userDoc?.company_name as string) ||
    companyNameInput ||
    companyId;
  const now = new Date().toISOString();

  for (let i = 0; i < chunks.length; i++) {
    totalIngestTokens += estimateTokens(chunks[i]);
    await insertOneInCollection(VECTORS_COLLECTION, {
      company_id: companyId,
      company_name: companyName,
      source: filename,
      chunk: i,
      text: chunks[i],
      created_at: now,
    });
  }

  const usageRecord = await recordUsageInSeparateCompanyCollection({
    company_id: companyId,
    company_name: companyName,
    endpoint: "/ingest",
    request_type: "FILE_INGEST",
    input_summary: `${filename} (${chunks.length} chunks)`,
    ingest_tokens: totalIngestTokens,
    prompt_tokens: 0,
    completion_tokens: 0,
    api_key: providedKey || undefined,
  });

  return {
    status: "ok",
    company_id: companyId,
    company_name: companyName,
    filename,
    chunks_stored: chunks.length,
    token_usage: {
      api_key_name: usageRecord.api_key_name,
      api_key_preview: usageRecord.api_key_preview,
      ingest_tokens: totalIngestTokens,
      request_total_tokens: totalIngestTokens,
      cumulative_tokens_used: usageRecord.cumulative_tokens_used,
      token_limit: usageRecord.token_limit,
      remaining_tokens: usageRecord.remaining_tokens,
      usage_collection: usageRecord.usage_collection,
      usage_status: usageRecord.usage_status,
    },
  };
}

export async function queryCompanyRagInPython(
  payload: {
    company_id?: string;
    password?: string;
    api_key?: string;
    question: string;
    top_k?: number;
  },
  trustedSessionAuth = false
) {
  let companyId = (payload.company_id || "").trim();
  const providedKey = (payload.api_key || "").trim();

  let keyDoc: PersonalApiKeyRecord | null = null;
  if (providedKey) {
    keyDoc = await resolveApiKeyRecord(providedKey);
    if (!keyDoc) {
      throw new Error("Invalid or revoked API key.");
    }
    companyId = keyDoc.company_id;
    trustedSessionAuth = true;
  }

  if (!companyId) {
    throw new Error("company_id or a valid api_key is required.");
  }

  const company = await findOneInCollection(COMPANIES_COLLECTION, {
    company_id: companyId,
  });
  const userDoc = await findOneInCollection(USERS_COLLECTION, {
    company_id: companyId,
  });

  if (!trustedSessionAuth) {
    const storedHash = String(company?.password_hash || userDoc?.password_hash || "");
    if (storedHash) {
      if (!payload.password) {
        throw new Error("Company API password or x-api-key is required.");
      }
      const ok = await verifyCompanyPasswordAny(payload.password, storedHash);
      if (!ok) {
        throw new Error("Invalid company_id or password.");
      }
    }
  }

  const detectedChunks = await autoDetectCompanyChunksInMongo(companyId);

  const qTerms = payload.question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  const scored = detectedChunks.map((doc) => {
    const text = doc.text;
    const lower = text.toLowerCase();
    let hits = 0;
    for (const term of qTerms) {
      if (lower.includes(term)) {
        hits += 1;
        const exactWord = new RegExp(`\\b${term}\\b`, "i");
        if (exactWord.test(text)) hits += 0.5;
      }
    }
    const score =
      qTerms.length > 0
        ? Math.min(0.99, Number((0.35 + (hits / (qTerms.length * 1.5)) * 0.64).toFixed(4)))
        : 0.5;
    return {
      source: doc.source,
      chunk: doc.chunk,
      text,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const topSources = scored.slice(0, payload.top_k || 4);

  const companyName =
    keyDoc?.company_name ||
    (company?.company_name as string) ||
    (userDoc?.company_name as string) ||
    companyId;

  const answer = synthesizeCleanAnswerFromChunks(payload.question, topSources);

  const contextText = topSources.map((s) => s.text).join("\n");
  const promptTokens =
    estimateTokens(payload.question + "\n" + contextText) + 45;
  const completionTokens = estimateTokens(answer);

  const usageRecord = await recordUsageInSeparateCompanyCollection({
    company_id: companyId,
    company_name: companyName,
    endpoint: "/chat",
    request_type: "RAG_CHAT",
    input_summary: payload.question,
    ingest_tokens: 0,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    api_key: providedKey || undefined,
  });

  return {
    company_id: companyId,
    company_name: companyName,
    answer,
    sources: topSources,
    token_usage: {
      api_key_name: usageRecord.api_key_name,
      api_key_preview: usageRecord.api_key_preview,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      request_total_tokens: usageRecord.request_total_tokens,
      cumulative_tokens_used: usageRecord.cumulative_tokens_used,
      token_limit: usageRecord.token_limit,
      remaining_tokens: usageRecord.remaining_tokens,
      usage_collection: usageRecord.usage_collection,
      usage_status: usageRecord.usage_status,
    },
  };
}

export async function deleteCompanyDocumentInPython(
  payload: {
    company_id: string;
    password?: string;
    source: string;
  },
  trustedSessionAuth = false
) {
  if (!trustedSessionAuth && payload.password) {
    const company = await findOneInCollection(COMPANIES_COLLECTION, {
      company_id: payload.company_id,
    });
    if (company?.password_hash) {
      const ok = await verifyCompanyPasswordAny(
        payload.password,
        String(company.password_hash)
      );
      if (!ok) {
        throw new Error("Invalid company_id or password.");
      }
    }
  }

  const deleted = await deleteManyInCollection(VECTORS_COLLECTION, {
    source: payload.source,
  });
  return {
    status: "ok",
    company_id: payload.company_id,
    source: payload.source,
    deleted_chunks: deleted,
  };
}
