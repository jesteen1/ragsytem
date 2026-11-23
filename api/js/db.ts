import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { NativeMongoWireClient } from "./mongoWire.ts";

/**
 * Fault-Tolerant MongoDB Adapter for the JS API (`api/js`).
 * Connects directly to MongoDB Atlas (`MONGODB_URI`) using either:
 *   1. The official `mongodb` driver (if installed), OR
 *   2. Our built-in zero-dependency `NativeMongoWireClient` (`mongoWire.ts`: OP_MSG + BSON + SCRAM-SHA-256 + mongodb+srv),
 * and falls back to a local JSON collection store only if no MongoDB cluster is reachable.
 */

export interface DocRecord {
  [key: string]: any;
}

const LOCAL_STORE_PATH = path.resolve(process.cwd(), "data", "mongodb_store.json");

interface LocalDatabaseDump {
  collections: Record<string, DocRecord[]>;
}

let cachedMongoDb: any = null;
let cachedWireClient: NativeMongoWireClient | null = null;
let lastConnectAttemptMs = 0;

export function readEnvKeyFallback(key: string): string | undefined {
  if (process.env[key]) {
    return process.env[key]?.trim().replace(/^["']|["']$/g, "");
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
  return undefined;
}

function isPlaceholderUri(uri: string | undefined): boolean {
  if (!uri) return true;
  return (
    uri.includes("<username>") ||
    uri.includes("<password>") ||
    uri.includes("<cluster-url>") ||
    !uri.startsWith("mongodb")
  );
}

function getDbNameFromEnvOrUri(): string {
  const envDb = readEnvKeyFallback("MONGODB_DB_NAME");
  if (envDb) return envDb;
  const uri = readEnvKeyFallback("MONGODB_URI") || "";
  try {
    const cleanUrl = uri.replace(/^mongodb(\+srv)?:\/\//, "http://");
    const parsed = new URL(cleanUrl);
    const pathDb = (parsed.pathname || "").replace(/^\/+/, "");
    if (pathDb) return pathDb;
  } catch {
    // ignore
  }
  return "company_rag_db";
}

async function getWireClient(): Promise<NativeMongoWireClient | null> {
  if (cachedWireClient && cachedWireClient.connected) {
    return cachedWireClient;
  }

  const now = Date.now();
  if (lastConnectAttemptMs > 0 && now - lastConnectAttemptMs < 10000) {
    return null;
  }
  lastConnectAttemptMs = now;

  const uri = readEnvKeyFallback("MONGODB_URI");
  if (isPlaceholderUri(uri)) {
    return null;
  }

  const dbName = getDbNameFromEnvOrUri();

  try {
    const wire = new NativeMongoWireClient();
    await wire.connect(uri!, dbName);
    cachedWireClient = wire;
    return wire;
  } catch {
    cachedWireClient = null;
    return null;
  }
}

async function getNativeMongoDb(): Promise<any | null> {
  if (cachedMongoDb) return cachedMongoDb;
  const uri = readEnvKeyFallback("MONGODB_URI");
  if (isPlaceholderUri(uri)) return null;

  try {
    const dynamicImport = new Function("mod", "return import(mod)");
    const mongodbModule = await dynamicImport("mongodb");
    const MongoClient = mongodbModule.MongoClient || mongodbModule.default?.MongoClient;
    if (!MongoClient) return null;

    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 3500,
      connectTimeoutMS: 3500,
    });
    await client.connect();
    cachedMongoDb = client.db(getDbNameFromEnvOrUri());
    return cachedMongoDb;
  } catch {
    return null;
  }
}

async function readLocalDump(): Promise<LocalDatabaseDump> {
  try {
    const raw = await fs.readFile(LOCAL_STORE_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.collections === "object") {
      return parsed as LocalDatabaseDump;
    }
  } catch {
    // Initialize empty dump if file doesn't exist yet
  }
  return { collections: {} };
}

async function writeLocalDump(dump: LocalDatabaseDump): Promise<void> {
  const dir = path.dirname(LOCAL_STORE_PATH);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(LOCAL_STORE_PATH, JSON.stringify(dump, null, 2), "utf-8");
}

function matchesQuery(doc: DocRecord, filter: DocRecord): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    if (doc[key] !== expected) {
      return false;
    }
  }
  return true;
}

export async function listCollectionNamesInDb(): Promise<string[]> {
  const db = await getNativeMongoDb();
  if (db) {
    try {
      const cols = await db.listCollections().toArray();
      return cols.map((c: any) => String(c.name));
    } catch {
      cachedMongoDb = null;
    }
  }

  const wire = await getWireClient();
  if (wire) {
    try {
      const res = await wire.command(wire.defaultDbName, {
        listCollections: 1,
        nameOnly: true,
      });
      const firstBatch = res?.cursor?.firstBatch || [];
      return firstBatch.map((c: any) => String(c.name)).filter(Boolean);
    } catch {
      wire.close();
      cachedWireClient = null;
    }
  }

  const dump = await readLocalDump();
  return Object.keys(dump.collections);
}

export async function findOneInCollection(
  collectionName: string,
  filter: DocRecord
): Promise<DocRecord | null> {
  const db = await getNativeMongoDb();
  if (db) {
    try {
      const doc = await db
        .collection(collectionName)
        .findOne(filter, { projection: { _id: 0 } });
      if (doc) return doc;
    } catch {
      cachedMongoDb = null;
    }
  }

  const wire = await getWireClient();
  if (wire) {
    try {
      const res = await wire.command(wire.defaultDbName, {
        find: collectionName,
        filter,
        projection: { _id: 0 },
        limit: 1,
      });
      const batch = res?.cursor?.firstBatch || [];
      if (batch.length > 0) return batch[0];
    } catch {
      wire.close();
      cachedWireClient = null;
    }
  }

  const dump = await readLocalDump();
  const col = dump.collections[collectionName] || [];
  return col.find((doc) => matchesQuery(doc, filter)) || null;
}

export async function findManyInCollection(
  collectionName: string,
  filter: DocRecord = {},
  sortDescField?: string,
  limitCount = 100
): Promise<DocRecord[]> {
  const db = await getNativeMongoDb();
  if (db) {
    try {
      let cursor = db
        .collection(collectionName)
        .find(filter, { projection: { _id: 0 } });
      if (sortDescField) {
        cursor = cursor.sort({ [sortDescField]: -1 });
      }
      const docs = await cursor.limit(limitCount).toArray();
      if (docs.length > 0) return docs;
    } catch {
      cachedMongoDb = null;
    }
  }

  const wire = await getWireClient();
  if (wire) {
    try {
      const cmd: Record<string, any> = {
        find: collectionName,
        filter,
        projection: { _id: 0 },
        limit: limitCount,
      };
      if (sortDescField) {
        cmd.sort = { [sortDescField]: -1 };
      }
      const res = await wire.command(wire.defaultDbName, cmd);
      const batch = res?.cursor?.firstBatch || [];
      if (batch.length > 0) return batch;
    } catch {
      wire.close();
      cachedWireClient = null;
    }
  }

  const dump = await readLocalDump();
  const col = dump.collections[collectionName] || [];
  let matched = col.filter((doc) => matchesQuery(doc, filter));
  if (sortDescField) {
    matched = matched.sort((a, b) =>
      String(b[sortDescField] || "").localeCompare(String(a[sortDescField] || ""))
    );
  }
  return matched.slice(0, limitCount);
}

export async function insertOneInCollection(
  collectionName: string,
  doc: DocRecord
): Promise<DocRecord> {
  const db = await getNativeMongoDb();
  if (db) {
    try {
      await db.collection(collectionName).insertOne({ ...doc });
    } catch {
      cachedMongoDb = null;
    }
  } else {
    const wire = await getWireClient();
    if (wire) {
      try {
        await wire.command(wire.defaultDbName, {
          insert: collectionName,
          documents: [{ ...doc }],
        });
      } catch {
        wire.close();
        cachedWireClient = null;
      }
    }
  }

  const dump = await readLocalDump();
  if (!dump.collections[collectionName]) {
    dump.collections[collectionName] = [];
  }
  dump.collections[collectionName].push({ ...doc });
  await writeLocalDump(dump);
  return doc;
}

export async function upsertOneInCollection(
  collectionName: string,
  filter: DocRecord,
  updateFields: DocRecord
): Promise<DocRecord> {
  const db = await getNativeMongoDb();
  if (db) {
    try {
      await db
        .collection(collectionName)
        .updateOne(filter, { $set: updateFields }, { upsert: true });
    } catch {
      cachedMongoDb = null;
    }
  } else {
    const wire = await getWireClient();
    if (wire) {
      try {
        await wire.command(wire.defaultDbName, {
          update: collectionName,
          updates: [
            {
              q: filter,
              u: { $set: updateFields },
              upsert: true,
              multi: false,
            },
          ],
        });
      } catch {
        wire.close();
        cachedWireClient = null;
      }
    }
  }

  const dump = await readLocalDump();
  if (!dump.collections[collectionName]) {
    dump.collections[collectionName] = [];
  }
  const col = dump.collections[collectionName];
  const idx = col.findIndex((doc) => matchesQuery(doc, filter));
  if (idx >= 0) {
    col[idx] = { ...col[idx], ...updateFields };
    await writeLocalDump(dump);
    return col[idx];
  } else {
    const created = { ...filter, ...updateFields };
    col.push(created);
    await writeLocalDump(dump);
    return created;
  }
}

export async function deleteManyInCollection(
  collectionName: string,
  filter: DocRecord
): Promise<number> {
  let deletedFromMongo = 0;
  const db = await getNativeMongoDb();
  if (db) {
    try {
      const res = await db.collection(collectionName).deleteMany(filter);
      deletedFromMongo = res.deletedCount || 0;
    } catch {
      cachedMongoDb = null;
    }
  } else {
    const wire = await getWireClient();
    if (wire) {
      try {
        const res = await wire.command(wire.defaultDbName, {
          delete: collectionName,
          deletes: [{ q: filter, limit: 0 }],
        });
        deletedFromMongo = Number(res?.n || 0);
      } catch {
        wire.close();
        cachedWireClient = null;
      }
    }
  }

  const dump = await readLocalDump();
  const col = dump.collections[collectionName] || [];
  const remaining = col.filter((doc) => !matchesQuery(doc, filter));
  const deletedLocal = col.length - remaining.length;
  dump.collections[collectionName] = remaining;
  await writeLocalDump(dump);
  return Math.max(deletedFromMongo, deletedLocal);
}
