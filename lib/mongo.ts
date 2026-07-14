/**
 * Real MongoDB connectivity for the Performance Bot.
 *
 * The provided account (pe_reader) is a read-only reader, so this module only
 * ever reads: it pings the server, lists databases/collections and samples
 * documents. All writes still go to the local JSON store in server.ts.
 */

import { MongoClient, type Db } from "mongodb";

const HOST = process.env.MONGO_HOST || "127.0.0.1";
const PORT = Number(process.env.MONGO_PORT || "27017");
const USERNAME = process.env.MONGO_USERNAME || "";
const PASSWORD = process.env.MONGO_PASSWORD || "";
const AUTH_SOURCE = process.env.MONGO_AUTH_SOURCE || "admin";
const DEFAULT_DB = process.env.MONGO_DB || "";

const CONFIGURED = Boolean(process.env.MONGO_HOST);

function buildUri(): string {
  const auth = USERNAME ? `${encodeURIComponent(USERNAME)}:${encodeURIComponent(PASSWORD)}@` : "";
  const params = new URLSearchParams();
  if (USERNAME) params.set("authSource", AUTH_SOURCE);
  params.set("directConnection", "true");
  const query = params.toString();
  return `mongodb://${auth}${HOST}:${PORT}/${DEFAULT_DB}${query ? `?${query}` : ""}`;
}

/** Connection string with the password redacted, safe to show in the UI. */
export function redactedUri(): string {
  const auth = USERNAME ? `${USERNAME}:****@` : "";
  return `mongodb://${auth}${HOST}:${PORT}/${DEFAULT_DB || ""}?authSource=${AUTH_SOURCE}`;
}

let client: MongoClient | null = null;
let connecting: Promise<MongoClient> | null = null;
let _resolvedDb: string | null = null;

async function getClient(): Promise<MongoClient> {
  if (client) return client;
  if (connecting) return connecting;
  connecting = (async () => {
    const c = new MongoClient(buildUri(), {
      serverSelectionTimeoutMS: 4000,
      connectTimeoutMS: 4000,
      maxPoolSize: 5
    });
    await c.connect();
    client = c;
    return c;
  })();
  try {
    return await connecting;
  } finally {
    connecting = null;
  }
}

/**
 * Determine which database to browse: the explicitly configured MONGO_DB, or
 * (when blank) the first non-system database the reader can see. Cached.
 */
async function resolveDbName(): Promise<string> {
  if (DEFAULT_DB) return DEFAULT_DB;
  if (_resolvedDb) return _resolvedDb;
  const c = await getClient();
  try {
    const list = await c.db().admin().listDatabases({ nameOnly: true });
    const dbs = (list?.databases || []).map((d: any) => d.name);
    _resolvedDb = dbs.find((d: string) => !["admin", "local", "config"].includes(d)) || dbs[0] || "test";
  } catch {
    _resolvedDb = "test";
  }
  return _resolvedDb;
}

export interface MongoStatus {
  configured: boolean;
  connected: boolean;
  host: string;
  port: number;
  databaseName: string;
  connectionString: string;
  status: "connected" | "disconnected" | "connecting";
  databases: string[];
  collections: { name: string; count: number }[];
  serverVersion?: string;
  error?: string;
}

/** Ping the server and gather a lightweight catalog for the UI + LLM context. */
export async function getMongoStatus(): Promise<MongoStatus> {
  const base: MongoStatus = {
    configured: CONFIGURED,
    connected: false,
    host: HOST,
    port: PORT,
    databaseName: DEFAULT_DB,
    connectionString: redactedUri(),
    status: "disconnected",
    databases: [],
    collections: []
  };
  if (!CONFIGURED) return base;

  try {
    const c = await getClient();
    const admin = c.db().admin();
    const ping = await admin.command({ ping: 1 }).catch(() => null);
    let serverVersion: string | undefined;
    try {
      const info = await admin.command({ buildInfo: 1 });
      serverVersion = info?.version;
    } catch {
      /* reader may lack buildInfo perms */
    }

    let databases: string[] = [];
    try {
      const list = await admin.listDatabases({ nameOnly: true });
      databases = (list?.databases || []).map((d: any) => d.name);
    } catch {
      if (DEFAULT_DB) databases = [DEFAULT_DB];
    }

    const targetDbName = await resolveDbName();
    let collections: { name: string; count: number }[] = [];
    if (targetDbName) {
      collections = await listCollections(targetDbName);
    }

    return {
      ...base,
      connected: Boolean(ping),
      status: ping ? "connected" : "disconnected",
      databaseName: targetDbName || DEFAULT_DB,
      databases,
      collections,
      serverVersion
    };
  } catch (err: any) {
    return { ...base, error: err?.message || String(err) };
  }
}

async function pickDb(dbName?: string): Promise<Db> {
  const name = dbName || (await resolveDbName());
  const c = await getClient();
  return c.db(name);
}

/** List collections in a database with (estimated) document counts. */
export async function listCollections(dbName?: string): Promise<{ name: string; count: number }[]> {
  try {
    const db = await pickDb(dbName);
    const cols = await db.listCollections({}, { nameOnly: true }).toArray();
    const out: { name: string; count: number }[] = [];
    for (const col of cols) {
      let count = 0;
      try {
        count = await db.collection(col.name).estimatedDocumentCount();
      } catch {
        /* ignore */
      }
      out.push({ name: col.name, count });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** Read up to `limit` documents from a collection, sanitized for JSON transport. */
export async function readCollection(
  collection: string,
  opts: { dbName?: string; limit?: number } = {}
): Promise<any[]> {
  const db = await pickDb(opts.dbName);
  const docs = await db
    .collection(collection)
    .find({}, { limit: opts.limit ?? 25 })
    .toArray();
  return docs.map(sanitize);
}

/**
 * READ-ONLY query used by the LLM router handoff. Builds a safe find() filter
 * from the canonical join keys (site_key / date_str) and returns sampled docs.
 * Never writes. Field names/operators are never taken from user free-text.
 */
export async function queryCollection(
  collection: string,
  opts: { site_key?: string; date_str?: string; limit?: number; dbName?: string } = {}
): Promise<any[]> {
  const db = await pickDb(opts.dbName);
  const filter: Record<string, any> = {};
  if (opts.site_key) filter.site_key = String(opts.site_key);
  if (opts.date_str) filter.date_str = String(opts.date_str);
  const docs = await db
    .collection(collection)
    .find(filter, { limit: opts.limit ?? 50 })
    .toArray();
  return docs.map(sanitize);
}

/** Compact human-readable catalog string used as LLM context. */
export async function getCatalogSummary(): Promise<string> {
  const status = await getMongoStatus();
  if (!status.configured) return "MongoDB: not configured.";
  if (!status.connected) return `MongoDB: configured at ${status.host}:${status.port} but currently unreachable (${status.error || "no ping"}).`;
  const cols = status.collections.map((c) => `${c.name} (~${c.count} docs)`).join(", ") || "no collections visible";
  return `MongoDB: connected to ${status.host}:${status.port}, database "${status.databaseName}". Databases: ${status.databases.join(", ") || "n/a"}. Collections in "${status.databaseName}": ${cols}.`;
}

/** Recursively convert BSON types (ObjectId, Date, etc.) to JSON-safe values. */
function sanitize(value: any): any {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(sanitize);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if (value._bsontype === "ObjectId" || typeof value?.toHexString === "function") {
      return value.toString();
    }
    if (typeof value?.toJSON === "function" && value._bsontype) {
      return value.toJSON();
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) out[k] = sanitize(v);
    return out;
  }
  return value;
}
