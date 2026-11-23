import crypto from "node:crypto";
import dns from "node:dns/promises";
import fsSync from "node:fs";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import { hashPasswordBcrypt, verifyPasswordBcrypt } from "./bcrypt.ts";
import {
  deleteManyInCollection,
  findOneInCollection,
  upsertOneInCollection,
} from "./db.ts";
import { validateBusinessOrPersonalEmail } from "./tempMailBlocker.ts";

export const SESSION_COOKIE_NAME = "session_token";
export const SESSION_COOKIE_DAYS = Number(process.env.SESSION_COOKIE_DAYS || "3");
export const SESSION_MAX_AGE_SECONDS = SESSION_COOKIE_DAYS * 24 * 60 * 60; // 3 days = 259,200 seconds

const USERS_COLLECTION = process.env.MONGODB_USERS_COLLECTION || "users";
const COMPANIES_COLLECTION = process.env.MONGODB_COMPANIES_COLLECTION || "companies";
const OTP_COLLECTION = process.env.MONGODB_OTP_COLLECTION || "otp_verifications";
const DEFAULT_TOKEN_LIMIT = Number(process.env.DEFAULT_COMPANY_TOKEN_LIMIT || "100000");

function readEnvSetting(key: string, defaultVal = ""): string {
  if (process.env[key]) {
    return process.env[key]!.trim().replace(/^["']|["']$/g, "");
  }
  const candidatePaths = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "aiservice", ".env"),
  ];
  for (const p of candidatePaths) {
    try {
      if (!fsSync.existsSync(p)) continue;
      const lines = fsSync.readFileSync(p, "utf-8").split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const k = trimmed.slice(0, eqIdx).trim();
        if (k === key) {
          const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
          process.env[key] = val;
          return val;
        }
      }
    } catch {
      // ignore
    }
  }
  return defaultVal;
}

function getAuthSecret(): string {
  return readEnvSetting("AUTH_SECRET", "token-project-super-secret-signing-key-2026");
}

export function sanitizeCompanyUsageCollection(companyName: string, companyId: string): string {
  const base = (companyName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const fallback = (companyId || "company")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${base || fallback || "company"}_usage`;
}

export function generateCompanyIdAtSignup(email: string, companyName?: string): string {
  const seed = (companyName || email.split("@")[0] || "company")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 10);
  const randomSuffix = crypto.randomBytes(3).toString("hex");
  return `comp_${seed || "org"}_${randomSuffix}`;
}

function hashOtp(email: string, otp: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(`${email.toLowerCase()}::${otp.trim()}`)
    .digest("hex");
}

export interface SessionUserPayload {
  email: string;
  company_id: string;
  company_name: string;
  usage_collection: string;
  api_created: boolean;
  iat: number;
  exp: number;
}

export function createThreeDaySessionToken(user: {
  email: string;
  company_id: string;
  company_name: string;
  usage_collection: string;
  api_created: boolean;
}): { token: string; expiresAt: Date; maxAgeSeconds: number } {
  const nowMs = Date.now();
  const expMs = nowMs + SESSION_MAX_AGE_SECONDS * 1000;
  const payload: SessionUserPayload = {
    email: user.email,
    company_id: user.company_id,
    company_name: user.company_name,
    usage_collection: user.usage_collection,
    api_created: Boolean(user.api_created),
    iat: nowMs,
    exp: expMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");

  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(expMs),
    maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
  };
}

export function verifySessionToken(token: string | undefined): SessionUserPayload | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".", 2);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8")
    ) as SessionUserPayload;
    if (!payload.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function extractSessionToken(
  request: Request,
  cookieStoreToken?: string
): string | undefined {
  if (cookieStoreToken) return cookieStoreToken;

  const headerToken = request.headers.get("x-session-token");
  if (headerToken) return headerToken.trim();

  const authHeader = request.headers.get("authorization");
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, "").trim();
  }

  const rawCookie = request.headers.get("cookie") || "";
  const parts = rawCookie.split(";");
  for (const part of parts) {
    const [k, ...vParts] = part.trim().split("=");
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(vParts.join("="));
    }
  }
  return undefined;
}

async function verifyEmailDomainHasMxRecords(domain: string): Promise<void> {
  try {
    const mxRecords = await dns.resolveMx(domain);
    if (!mxRecords || mxRecords.length === 0) {
      throw new Error(
        `The email domain '${domain}' does not have valid mail servers (no MX records found). Please enter a valid email address.`
      );
    }
  } catch (err: any) {
    if (err?.code === "ENOTFOUND" || err?.code === "ENODATA" || err?.code === "ESERVFAIL") {
      throw new Error(
        `The email domain '${domain}' cannot receive email (${err.code}). Please enter a valid email address.`
      );
    }
    if (err?.message?.includes("does not have valid mail servers")) {
      throw err;
    }
  }
}

async function sendSmtpViaNativeTls(params: {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const { host, port, user, pass, from, to, subject, text, html } = params;

  function createLineReader(socket: net.Socket | tls.TLSSocket) {
    let buffer = "";
    const listeners: Array<{
      resolve: (resp: { code: number; text: string }) => void;
      reject: (err: Error) => void;
    }> = [];

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf-8");
      const lines = buffer.split("\r\n");
      buffer = lines.pop() || "";

      const completedLines: string[] = [];
      for (const line of lines) {
        completedLines.push(line);
        if (line.length >= 3 && (line.length === 3 || line[3] === " ")) {
          const code = Number(line.slice(0, 3));
          const fullText = completedLines.join("\n");
          completedLines.length = 0;
          const waiter = listeners.shift();
          if (waiter) {
            waiter.resolve({ code, text: fullText });
          }
        }
      }
    };

    const onError = (err: Error) => {
      while (listeners.length > 0) {
        listeners.shift()?.reject(err);
      }
    };

    socket.on("data", onData);
    socket.on("error", onError);

    return {
      readResponse(timeoutMs = 15000): Promise<{ code: number; text: string }> {
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            reject(new Error(`SMTP timeout waiting for response from ${host}:${port}`));
          }, timeoutMs);
          listeners.push({
            resolve: (res) => {
              clearTimeout(timer);
              resolve(res);
            },
            reject: (err) => {
              clearTimeout(timer);
              reject(err);
            },
          });
        });
      },
      detach() {
        socket.off("data", onData);
        socket.off("error", onError);
      },
    };
  }

  async function sendCmd(
    socket: net.Socket | tls.TLSSocket,
    reader: ReturnType<typeof createLineReader>,
    command: string,
    expectedCodes: number[]
  ) {
    socket.write(command + "\r\n");
    const resp = await reader.readResponse();
    if (!expectedCodes.includes(resp.code)) {
      throw new Error(`SMTP error (${resp.code}): ${resp.text}`);
    }
    return resp;
  }

  let activeSocket: net.Socket | tls.TLSSocket;
  if (port === 465) {
    activeSocket = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const s = tls.connect(
        { host, port, servername: host, rejectUnauthorized: false },
        () => resolve(s)
      );
      s.once("error", reject);
    });
  } else {
    activeSocket = await new Promise<net.Socket>((resolve, reject) => {
      const s = net.createConnection({ host, port }, () => resolve(s));
      s.once("error", reject);
    });
  }

  try {
    let reader = createLineReader(activeSocket);
    const greeting = await reader.readResponse();
    if (greeting.code !== 220) {
      throw new Error(`Unexpected SMTP greeting: ${greeting.text}`);
    }

    await sendCmd(activeSocket, reader, `EHLO localhost`, [250]);

    if (port !== 465) {
      await sendCmd(activeSocket, reader, `STARTTLS`, [220]);
      reader.detach();
      activeSocket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect(
          { socket: activeSocket as net.Socket, servername: host, rejectUnauthorized: false },
          () => resolve(tlsSock)
        );
        tlsSock.once("error", reject);
      });
      reader = createLineReader(activeSocket);
      await sendCmd(activeSocket, reader, `EHLO localhost`, [250]);
    }

    await sendCmd(activeSocket, reader, `AUTH LOGIN`, [334]);
    await sendCmd(
      activeSocket,
      reader,
      Buffer.from(user, "utf-8").toString("base64"),
      [334]
    );
    await sendCmd(
      activeSocket,
      reader,
      Buffer.from(pass, "utf-8").toString("base64"),
      [235]
    );

    const cleanFrom = from.includes("<")
      ? from.match(/<([^>]+)>/)?.[1] || user
      : from;

    await sendCmd(activeSocket, reader, `MAIL FROM:<${cleanFrom}>`, [250]);
    await sendCmd(activeSocket, reader, `RCPT TO:<${to}>`, [250, 251]);
    await sendCmd(activeSocket, reader, `DATA`, [354]);

    const boundary = `vp_boundary_${crypto.randomBytes(8).toString("hex")}`;
    const messageLines = [
      `From: VectorPulse Security <${cleanFrom}>`,
      `To: <${to}>`,
      `Subject: ${subject}`,
      `Date: ${new Date().toUTCString()}`,
      `MIME-Version: 1.0`,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      ``,
      `--${boundary}`,
      `Content-Type: text/plain; charset="UTF-8"`,
      ``,
      text,
      ``,
      `--${boundary}`,
      `Content-Type: text/html; charset="UTF-8"`,
      ``,
      html,
      ``,
      `--${boundary}--`,
      `.`,
    ];

    await sendCmd(activeSocket, reader, messageLines.join("\r\n"), [250]);
    try {
      await sendCmd(activeSocket, reader, `QUIT`, [221]);
    } catch {
      // ignore close
    }
  } finally {
    activeSocket.destroy();
  }
}

async function deliverOtpEmailToInbox(
  email: string,
  otpCode: string,
  companyName: string
): Promise<void> {
  const smtpHost = readEnvSetting("SMTP_HOST", "smtp.gmail.com");
  const smtpPort = Number(readEnvSetting("SMTP_PORT", "587"));
  const smtpUser = readEnvSetting("SMTP_USER", "");
  const smtpPass = readEnvSetting("SMTP_PASS", "");
  const smtpFrom = readEnvSetting("SMTP_FROM", "") || smtpUser;

  if (
    !smtpHost ||
    !smtpUser ||
    !smtpPass ||
    smtpUser === "your-email@gmail.com" ||
    smtpPass === "your-app-password"
  ) {
    throw new Error(
      "SMTP email credentials are not configured yet. Please set your real SMTP_USER and SMTP_PASS (Gmail App Password) in aiservice/.env so the verification OTP can be emailed to the user."
    );
  }

  const subject = `VectorPulse Signup Verification OTP: ${otpCode}`;
  const text = [
    `Hello ${companyName},`,
    ``,
    `Your 6-digit email verification OTP code to complete your VectorPulse signup is:`,
    ``,
    `    ${otpCode}`,
    ``,
    `This code expires in 10 minutes. Enter this code on the Sign Up verification screen to activate your account and Company RAG API.`,
  ].join("\n");

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0f172a; color: #f8fafc; border-radius: 12px;">
      <h2 style="margin-top: 0; color: #818cf8;">VectorPulse Email Verification</h2>
      <p style="font-size: 14px; color: #cbd5e1;">
        Hello <strong>${companyName}</strong>, enter the 6-digit verification code below to verify your email address and complete your account signup:
      </p>
      <div style="margin: 24px 0; padding: 16px; background: #020617; border: 1px solid #334155; border-radius: 8px; text-align: center; font-size: 28px; font-family: monospace; letter-spacing: 8px; font-weight: bold; color: #38bdf8;">
        ${otpCode}
      </div>
      <p style="font-size: 12px; color: #64748b;">
        This code expires in 10 minutes. If you did not request this code, you can safely ignore this email.
      </p>
    </div>
  `;

  try {
    const dynamicImport = new Function("mod", "return import(mod)");
    const nodemailer = await dynamicImport("nodemailer");
    const createTransport =
      nodemailer.createTransport || nodemailer.default?.createTransport;
    if (createTransport) {
      const transporter = createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: smtpFrom,
        to: email,
        subject,
        text,
        html,
      });
      return;
    }
  } catch (err: any) {
    if (
      err?.code !== "ERR_MODULE_NOT_FOUND" &&
      !String(err?.message || "").includes("Cannot find package")
    ) {
      throw new Error(
        `SMTP delivery failed: ${err?.message || "Check SMTP_USER and SMTP_PASS in .env"}`
      );
    }
  }

  await sendSmtpViaNativeTls({
    host: smtpHost,
    port: smtpPort,
    user: smtpUser,
    pass: smtpPass,
    from: smtpFrom,
    to: email,
    subject,
    text,
    html,
  });
}

/**
 * Step 1 of Sign Up:
 * Collects Company Name, Email, and Password from user, hashes password with bcrypt ($2b$10$...),
 * validates email (anti-temp-mail + DNS MX), stores pending signup in `otp_verifications`,
 * and emails the 6-digit OTP to the user's inbox.
 */
export async function sendEmailOtp(
  rawEmail: string,
  rawCompanyName?: string,
  rawPassword?: string
) {
  const companyName = (rawCompanyName || "").trim();
  const password = String(rawPassword || "");

  if (!companyName) {
    throw new Error("Company Name is required to sign up.");
  }
  if (password.length < 6) {
    throw new Error("Password must be at least 6 characters long.");
  }

  // 1. Block disposable / temporary email domains
  const validation = validateBusinessOrPersonalEmail(rawEmail);
  if (!validation.valid) {
    throw new Error(validation.reason || "Invalid email address.");
  }

  const email = validation.normalizedEmail;

  // 2. Check if user is already signed up & verified in `users` collection
  const existingUser = await findOneInCollection(USERS_COLLECTION, { email });
  if (existingUser && existingUser.email_verified && existingUser.password_hash) {
    throw new Error(
      "An account with this email already exists. Please sign in on the Login page with your email and password."
    );
  }

  // 3. Verify domain has valid DNS MX records to receive real emails
  await verifyEmailDomainHasMxRecords(validation.domain);

  // 4. Hash the user's password with bcrypt ($2b$10$...)
  const passwordBcryptHash = await hashPasswordBcrypt(password, 10);

  // 5. Generate 6-digit OTP and store only the OTP hash + bcrypt password hash in MongoDB
  const otpCode = String(crypto.randomInt(100000, 999999));
  const now = Date.now();
  const expiresAt = now + 10 * 60 * 1000; // 10 minutes

  await upsertOneInCollection(
    OTP_COLLECTION,
    { email },
    {
      email,
      company_name: companyName,
      password_hash: passwordBcryptHash,
      otp_hash: hashOtp(email, otpCode),
      expires_at: expiresAt,
      attempts: 0,
      created_at: new Date(now).toISOString(),
    }
  );

  // 6. Send the 6-digit OTP strictly to the user's email inbox via SMTP
  try {
    await deliverOtpEmailToInbox(email, otpCode, companyName);
  } catch (smtpErr: any) {
    await deleteManyInCollection(OTP_COLLECTION, { email });
    throw new Error(
      smtpErr?.message ||
        "Could not send verification OTP email. Please check your email address and SMTP configuration in .env."
    );
  }

  return {
    status: "ok",
    email,
    expires_in_seconds: 600,
    delivery: "smtp_email",
    message: `A 6-digit verification OTP has been sent to ${email}. Please check your email inbox and enter the OTP to verify and complete your signup.`,
  };
}

/**
 * Step 2 of Sign Up:
 * Verifies the 6-digit OTP from the user's email, creates `company_id` in the `users` collection
 * with the bcrypt-hashed password, initializes the company record in `companies`, and logs the user in
 * with a 3-day session cookie.
 */
export async function verifyEmailOtp(
  rawEmail: string,
  rawOtp: string,
  rawCompanyName?: string,
  rawPassword?: string
) {
  const validation = validateBusinessOrPersonalEmail(rawEmail);
  if (!validation.valid) {
    throw new Error(validation.reason || "Invalid email address.");
  }

  const email = validation.normalizedEmail;
  const otp = (rawOtp || "").trim();
  if (!/^\d{6}$/.test(otp)) {
    throw new Error("Please enter the 6-digit numeric OTP sent to your email.");
  }

  const otpDoc = await findOneInCollection(OTP_COLLECTION, { email });
  if (!otpDoc) {
    throw new Error(
      "No pending signup OTP found for this email. Please submit the signup form to receive an OTP email first."
    );
  }

  if (Date.now() > Number(otpDoc.expires_at || 0)) {
    await deleteManyInCollection(OTP_COLLECTION, { email });
    throw new Error("Your OTP has expired. Please request a new OTP email.");
  }

  const expectedHash = hashOtp(email, otp);
  if (otpDoc.otp_hash !== expectedHash) {
    const attempts = Number(otpDoc.attempts || 0) + 1;
    if (attempts >= 5) {
      await deleteManyInCollection(OTP_COLLECTION, { email });
      throw new Error("Too many invalid OTP attempts. Please request a new OTP email.");
    }
    await upsertOneInCollection(OTP_COLLECTION, { email }, { attempts });
    throw new Error("Invalid 6-digit OTP code. Please check your email inbox and try again.");
  }

  // Retrieve the bcrypt password hash stored during Step 1 (or hash rawPassword if provided)
  let passwordBcryptHash = String(otpDoc.password_hash || "");
  if (!passwordBcryptHash.startsWith("$2") && rawPassword) {
    passwordBcryptHash = await hashPasswordBcrypt(rawPassword, 10);
  }

  await deleteManyInCollection(OTP_COLLECTION, { email });

  const existingUser = await findOneInCollection(USERS_COLLECTION, { email });
  const nowIso = new Date().toISOString();

  const resolvedCompanyName =
    (rawCompanyName || "").trim() ||
    (otpDoc.company_name as string) ||
    (existingUser?.company_name as string) ||
    email.split("@")[0];

  // Auto-generate unique `company_id` at signup and store it in the `users` collection
  const companyId =
    (existingUser?.company_id as string) ||
    generateCompanyIdAtSignup(email, resolvedCompanyName);

  const usageCollection = sanitizeCompanyUsageCollection(resolvedCompanyName, companyId);

  const userRecord = await upsertOneInCollection(
    USERS_COLLECTION,
    { email },
    {
      email,
      company_id: companyId,
      company_name: resolvedCompanyName,
      password_hash: passwordBcryptHash,
      email_verified: true,
      usage_collection: usageCollection,
      api_created: true,
      created_at: (existingUser?.created_at as string) || nowIso,
      last_login: nowIso,
      cookie_expires_in_days: SESSION_COOKIE_DAYS,
    }
  );

  // Also initialize the company's RAG API record in `companies` using the same bcrypt password hash
  await upsertOneInCollection(
    COMPANIES_COLLECTION,
    { company_id: companyId },
    {
      company_id: companyId,
      company_name: resolvedCompanyName,
      owner_email: email,
      password_hash: passwordBcryptHash,
      usage_collection: usageCollection,
      token_limit: DEFAULT_TOKEN_LIMIT,
      tokens_used: {
        ingest_tokens: 0,
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      },
      api_status: "ACTIVE",
      created_at: nowIso,
      updated_at: nowIso,
    }
  );

  const session = createThreeDaySessionToken({
    email,
    company_id: companyId,
    company_name: resolvedCompanyName,
    usage_collection: usageCollection,
    api_created: Boolean(userRecord.api_created),
  });

  return {
    user: {
      email,
      company_id: companyId,
      company_name: resolvedCompanyName,
      usage_collection: usageCollection,
      api_created: true,
      created_at: userRecord.created_at,
      last_login: nowIso,
    },
    session,
  };
}

/**
 * Subsequent Login after Sign Up:
 * Authenticates the user by Email + Password against the bcrypt password_hash stored in `users`,
 * and issues a 3-day session cookie.
 */
export async function loginWithEmailAndPassword(
  rawEmail: string,
  rawPassword: string
) {
  const email = (rawEmail || "").trim().toLowerCase();
  const password = String(rawPassword || "");

  if (!email || !password) {
    throw new Error("Please enter both your email address and password.");
  }

  const userDoc = await findOneInCollection(USERS_COLLECTION, { email });
  if (!userDoc || !userDoc.password_hash) {
    throw new Error(
      "No verified account found for this email. Please Sign Up and verify your email OTP first."
    );
  }

  const isPasswordValid = await verifyPasswordBcrypt(
    password,
    String(userDoc.password_hash)
  );
  if (!isPasswordValid) {
    throw new Error("Invalid email or password. Please try again.");
  }

  const nowIso = new Date().toISOString();
  const companyId =
    (userDoc.company_id as string) ||
    generateCompanyIdAtSignup(email, userDoc.company_name as string);
  const companyName = (userDoc.company_name as string) || email.split("@")[0];
  const usageCollection =
    (userDoc.usage_collection as string) ||
    sanitizeCompanyUsageCollection(companyName, companyId);

  await upsertOneInCollection(
    USERS_COLLECTION,
    { email },
    {
      last_login: nowIso,
      company_id: companyId,
      usage_collection: usageCollection,
    }
  );

  const session = createThreeDaySessionToken({
    email,
    company_id: companyId,
    company_name: companyName,
    usage_collection: usageCollection,
    api_created: Boolean(userDoc.api_created ?? true),
  });

  return {
    user: {
      email,
      company_id: companyId,
      company_name: companyName,
      usage_collection: usageCollection,
      api_created: Boolean(userDoc.api_created ?? true),
      created_at: userDoc.created_at,
      last_login: nowIso,
    },
    session,
  };
}

export async function getAuthenticatedUserFromToken(token: string | undefined) {
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const dbUser = await findOneInCollection(USERS_COLLECTION, { email: payload.email });
  if (!dbUser) {
    return payload;
  }

  return {
    email: (dbUser.email as string) || payload.email,
    company_id: (dbUser.company_id as string) || payload.company_id,
    company_name: (dbUser.company_name as string) || payload.company_name,
    usage_collection:
      (dbUser.usage_collection as string) ||
      sanitizeCompanyUsageCollection(
        (dbUser.company_name as string) || payload.company_name,
        (dbUser.company_id as string) || payload.company_id
      ),
    api_created: Boolean(dbUser.api_created ?? true),
    exp: payload.exp,
  };
}
