import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";

/**
 * Zero-Dependency Native Node.js MongoDB Atlas Wire Protocol Client (OP_MSG + BSON + SCRAM-SHA-256 + mongodb+srv).
 * Allows connecting directly to MongoDB Atlas (`MONGODB_URI`) using only Node built-in modules (`dns`, `tls`, `net`, `crypto`)
 * even when the `mongodb` npm package is not installed in `node_modules`.
 */

// ============================================================================
// 1. Minimal BSON Serializer & Deserializer
// ============================================================================

export function serializeBson(doc: Record<string, any>): Buffer {
  const chunks: Buffer[] = [];

  function writeCString(str: string) {
    chunks.push(Buffer.from(str, "utf-8"), Buffer.from([0x00]));
  }

  function writeElement(key: string, val: any) {
    if (val === undefined || typeof val === "function") return;

    if (val === null) {
      chunks.push(Buffer.from([0x0a]));
      writeCString(key);
      return;
    }

    if (typeof val === "boolean") {
      chunks.push(Buffer.from([0x08]));
      writeCString(key);
      chunks.push(Buffer.from([val ? 0x01 : 0x00]));
      return;
    }

    if (typeof val === "number") {
      if (Number.isInteger(val) && val >= -2147483648 && val <= 2147483647) {
        chunks.push(Buffer.from([0x10]));
        writeCString(key);
        const b = Buffer.alloc(4);
        b.writeInt32LE(val, 0);
        chunks.push(b);
      } else {
        chunks.push(Buffer.from([0x01]));
        writeCString(key);
        const b = Buffer.alloc(8);
        b.writeDoubleLE(val, 0);
        chunks.push(b);
      }
      return;
    }

    if (typeof val === "bigint") {
      chunks.push(Buffer.from([0x12]));
      writeCString(key);
      const b = Buffer.alloc(8);
      b.writeBigInt64LE(val, 0);
      chunks.push(b);
      return;
    }

    if (typeof val === "string") {
      chunks.push(Buffer.from([0x02]));
      writeCString(key);
      const strBuf = Buffer.from(val, "utf-8");
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeInt32LE(strBuf.length + 1, 0);
      chunks.push(lenBuf, strBuf, Buffer.from([0x00]));
      return;
    }

    if (val instanceof Date) {
      chunks.push(Buffer.from([0x09]));
      writeCString(key);
      const b = Buffer.alloc(8);
      b.writeBigInt64LE(BigInt(val.getTime()), 0);
      chunks.push(b);
      return;
    }

    if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
      const binBuf = Buffer.from(val);
      chunks.push(Buffer.from([0x05]));
      writeCString(key);
      const lenBuf = Buffer.alloc(5);
      lenBuf.writeInt32LE(binBuf.length, 0);
      lenBuf[4] = 0x00; // generic binary subtype
      chunks.push(lenBuf, binBuf);
      return;
    }

    if (Array.isArray(val)) {
      chunks.push(Buffer.from([0x04]));
      writeCString(key);
      const arrObj: Record<string, any> = {};
      for (let i = 0; i < val.length; i++) {
        arrObj[String(i)] = val[i];
      }
      chunks.push(serializeBson(arrObj));
      return;
    }

    if (typeof val === "object") {
      chunks.push(Buffer.from([0x03]));
      writeCString(key);
      chunks.push(serializeBson(val));
      return;
    }
  }

  for (const [k, v] of Object.entries(doc)) {
    writeElement(k, v);
  }

  chunks.push(Buffer.from([0x00]));
  const body = Buffer.concat(chunks);
  const totalLen = Buffer.alloc(4);
  totalLen.writeInt32LE(body.length + 4, 0);
  return Buffer.concat([totalLen, body]);
}

export function deserializeBson(buf: Buffer, offset = 0): Record<string, any> {
  const docLen = buf.readInt32LE(offset);
  const endOffset = offset + docLen;
  let pos = offset + 4;
  const result: Record<string, any> = {};

  function readCString(): string {
    const zeroIdx = buf.indexOf(0x00, pos);
    const s = buf.toString("utf-8", pos, zeroIdx);
    pos = zeroIdx + 1;
    return s;
  }

  while (pos < endOffset - 1) {
    const type = buf[pos++];
    if (type === 0x00) break;
    const key = readCString();

    switch (type) {
      case 0x01: {
        // Double
        result[key] = buf.readDoubleLE(pos);
        pos += 8;
        break;
      }
      case 0x02: {
        // String
        const strLen = buf.readInt32LE(pos);
        pos += 4;
        result[key] = buf.toString("utf-8", pos, pos + strLen - 1);
        pos += strLen;
        break;
      }
      case 0x03: {
        // Embedded Document
        const subLen = buf.readInt32LE(pos);
        result[key] = deserializeBson(buf, pos);
        pos += subLen;
        break;
      }
      case 0x04: {
        // Array
        const subLen = buf.readInt32LE(pos);
        const subObj = deserializeBson(buf, pos);
        pos += subLen;
        const arr: any[] = [];
        const keys = Object.keys(subObj).sort((a, b) => Number(a) - Number(b));
        for (const k of keys) {
          arr.push(subObj[k]);
        }
        result[key] = arr;
        break;
      }
      case 0x05: {
        // Binary
        const binLen = buf.readInt32LE(pos);
        pos += 5; // 4 bytes length + 1 byte subtype
        result[key] = Buffer.from(buf.subarray(pos, pos + binLen));
        pos += binLen;
        break;
      }
      case 0x07: {
        // ObjectId (12 bytes)
        result[key] = buf.subarray(pos, pos + 12).toString("hex");
        pos += 12;
        break;
      }
      case 0x08: {
        // Boolean
        result[key] = buf[pos++] !== 0x00;
        break;
      }
      case 0x09: {
        // UTC Date
        const ms = Number(buf.readBigInt64LE(pos));
        pos += 8;
        result[key] = new Date(ms).toISOString();
        break;
      }
      case 0x0a: {
        // Null
        result[key] = null;
        break;
      }
      case 0x10: {
        // Int32
        result[key] = buf.readInt32LE(pos);
        pos += 4;
        break;
      }
      case 0x11:
      case 0x12: {
        // Timestamp / Int64
        result[key] = Number(buf.readBigInt64LE(pos));
        pos += 8;
        break;
      }
      default: {
        // Skip unknown BSON type safely by stopping current doc parse
        pos = endOffset - 1;
        break;
      }
    }
  }

  return result;
}

// ============================================================================
// 2. MongoDB Wire Protocol (OP_MSG = 2013) & SCRAM-SHA-256 Client
// ============================================================================

interface ParsedMongoUri {
  isSrv: boolean;
  username: string;
  password: string;
  hosts: Array<{ host: string; port: number }>;
  defaultDb: string;
  authSource: string;
  useTls: boolean;
}

async function parseMongoUri(uri: string): Promise<ParsedMongoUri> {
  const isSrv = uri.startsWith("mongodb+srv://");
  const cleanUrl = uri.replace(/^mongodb(\+srv)?:\/\//, "http://");
  const parsed = new URL(cleanUrl);

  const username = decodeURIComponent(parsed.username || "");
  const password = decodeURIComponent(parsed.password || "");
  const defaultDb = (parsed.pathname || "").replace(/^\/+/, "") || "company_rag_db";
  const authSource = parsed.searchParams.get("authSource") || "admin";
  const tlsParam = parsed.searchParams.get("tls") || parsed.searchParams.get("ssl");
  const useTls = isSrv || tlsParam === "true" || parsed.hostname.endsWith(".mongodb.net");

  const hosts: Array<{ host: string; port: number }> = [];

  if (isSrv) {
    try {
      const srvRecords = await dns.resolveSrv(`_mongodb._tcp.${parsed.hostname}`);
      for (const rec of srvRecords) {
        hosts.push({ host: rec.name, port: rec.port || 27017 });
      }
    } catch {
      hosts.push({ host: parsed.hostname, port: 27017 });
    }
  } else {
    const rawHostList = uri
      .replace(/^mongodb:\/\//, "")
      .split("/")[0]
      .split("@")
      .pop()!;
    for (const h of rawHostList.split(",")) {
      const [hostname, portStr] = h.trim().split(":");
      hosts.push({ host: hostname, port: Number(portStr || "27017") });
    }
  }

  return {
    isSrv,
    username,
    password,
    hosts,
    defaultDb,
    authSource,
    useTls,
  };
}

export class NativeMongoWireClient {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private reqId = 1;
  private buffer = Buffer.alloc(0);
  private pending: Array<{
    resolve: (doc: Record<string, any>) => void;
    reject: (err: Error) => void;
  }> = [];
  public connected = false;
  public defaultDbName = "company_rag_db";

  async connect(uri: string, fallbackDbName = "company_rag_db"): Promise<void> {
    const parsed = await parseMongoUri(uri);
    this.defaultDbName = fallbackDbName || parsed.defaultDb || "company_rag_db";

    let lastErr: Error | null = null;
    for (const target of parsed.hosts) {
      try {
        await this.connectToHost(target.host, target.port, parsed.useTls);
        // Check if this node is primary (or readable)
        const hello = await this.command("admin", { hello: 1 });
        if (parsed.username && parsed.password) {
          await this.authenticateScramSha256(
            parsed.username,
            parsed.password,
            parsed.authSource
          );
        }
        // Prefer writable primary if multiple hosts exist
        if (hello.isWritablePrimary || parsed.hosts.length === 1) {
          this.connected = true;
          return;
        }
        this.close();
      } catch (err: any) {
        lastErr = err;
        this.close();
      }
    }

    throw lastErr || new Error("Could not connect to any MongoDB host.");
  }

  private connectToHost(host: string, port: number, useTls: boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`MongoDB connection timeout to ${host}:${port}`));
      }, 4500);

      const onConnect = (sock: net.Socket | tls.TLSSocket) => {
        clearTimeout(timer);
        this.socket = sock;
        this.buffer = Buffer.alloc(0);
        sock.on("data", (chunk: Buffer) => this.onData(chunk));
        sock.on("error", (err: Error) => this.onError(err));
        sock.on("close", () => {
          this.connected = false;
        });
        resolve();
      };

      if (useTls) {
        const s = tls.connect(
          { host, port, servername: host, rejectUnauthorized: false },
          () => onConnect(s)
        );
        s.once("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
      } else {
        const s = net.createConnection({ host, port }, () => onConnect(s));
        s.once("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
      }
    });
  }

  private onData(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 4) {
      const msgLen = this.buffer.readInt32LE(0);
      if (this.buffer.length < msgLen) break;

      const msgBuf = this.buffer.subarray(0, msgLen);
      this.buffer = this.buffer.subarray(msgLen);

      const opCode = msgBuf.readInt32LE(12);
      let doc: Record<string, any> = {};
      if (opCode === 2013) {
        // OP_MSG: 16-byte header + 4-byte flags + 1-byte section kind (0) = offset 21
        doc = deserializeBson(msgBuf, 21);
      } else if (opCode === 1) {
        // OP_REPLY: 16-byte header + 20-byte reply header = offset 36
        doc = deserializeBson(msgBuf, 36);
      }

      const waiter = this.pending.shift();
      if (waiter) {
        waiter.resolve(doc);
      }
    }
  }

  private onError(err: Error) {
    this.connected = false;
    while (this.pending.length > 0) {
      this.pending.shift()?.reject(err);
    }
  }

  async command(dbName: string, cmdObj: Record<string, any>): Promise<Record<string, any>> {
    if (!this.socket) {
      throw new Error("MongoDB socket is not connected.");
    }

    const fullCmd = { ...cmdObj, $db: dbName };
    const bsonPayload = serializeBson(fullCmd);

    // OP_MSG header (16 bytes) + flagBits (4 bytes) + payloadType 0 (1 byte)
    const msgLen = 16 + 4 + 1 + bsonPayload.length;
    const header = Buffer.alloc(21);
    header.writeInt32LE(msgLen, 0);
    header.writeInt32LE(this.reqId++, 4);
    header.writeInt32LE(0, 8);
    header.writeInt32LE(2013, 12); // OP_MSG
    header.writeUInt32LE(0, 16); // flagBits = 0
    header[20] = 0x00; // section kind 0

    const packet = Buffer.concat([header, bsonPayload]);

    const resp = await new Promise<Record<string, any>>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`MongoDB command timeout on ${Object.keys(cmdObj)[0]}`));
      }, 6000);
      this.pending.push({
        resolve: (d) => {
          clearTimeout(timer);
          resolve(d);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.socket!.write(packet);
    });

    if (resp.ok === 0) {
      throw new Error(resp.errmsg || `MongoDB command failed: ${JSON.stringify(resp)}`);
    }
    return resp;
  }

  private async authenticateScramSha256(
    username: string,
    password: string,
    authDb: string
  ): Promise<void> {
    const cleanUser = username.replace(/=/g, "=3D").replace(/,/g, "=2C");
    const clientNonce = crypto.randomBytes(24).toString("base64");
    const clientFirstBare = `n=${cleanUser},r=${clientNonce}`;
    const clientFirstMsg = `n,,${clientFirstBare}`;

    const startRes = await this.command(authDb, {
      saslStart: 1,
      mechanism: "SCRAM-SHA-256",
      payload: Buffer.from(clientFirstMsg, "utf-8"),
      autoAuthorize: 1,
    });

    const serverFirstStr = Buffer.from(startRes.payload).toString("utf-8");
    const parsedServer: Record<string, string> = {};
    for (const part of serverFirstStr.split(",")) {
      const k = part[0];
      const v = part.slice(2);
      parsedServer[k] = v;
    }

    const rNonce = parsedServer["r"];
    const saltBuf = Buffer.from(parsedServer["s"], "base64");
    const iterations = parseInt(parsedServer["i"], 10);

    if (!rNonce || !rNonce.startsWith(clientNonce)) {
      throw new Error("SCRAM-SHA-256 server nonce mismatch.");
    }

    const clientFinalWithoutProof = `c=biws,r=${rNonce}`;
    const saltedPassword = crypto.pbkdf2Sync(
      password.normalize("NFKC"),
      saltBuf,
      iterations,
      32,
      "sha256"
    );
    const clientKey = crypto
      .createHmac("sha256", saltedPassword)
      .update("Client Key")
      .digest();
    const storedKey = crypto.createHash("sha256").update(clientKey).digest();
    const authMessage = `${clientFirstBare},${serverFirstStr},${clientFinalWithoutProof}`;
    const clientSignature = crypto
      .createHmac("sha256", storedKey)
      .update(authMessage)
      .digest();

    const clientProof = Buffer.alloc(clientKey.length);
    for (let i = 0; i < clientKey.length; i++) {
      clientProof[i] = clientKey[i] ^ clientSignature[i];
    }

    const clientFinalMsg = `${clientFinalWithoutProof},p=${clientProof.toString("base64")}`;

    const contRes = await this.command(authDb, {
      saslContinue: 1,
      conversationId: startRes.conversationId,
      payload: Buffer.from(clientFinalMsg, "utf-8"),
    });

    if (!contRes.done) {
      await this.command(authDb, {
        saslContinue: 1,
        conversationId: startRes.conversationId,
        payload: Buffer.alloc(0),
      });
    }
  }

  close() {
    this.connected = false;
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }
}
