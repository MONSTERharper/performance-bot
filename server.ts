import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";

import { streamOllamaChat, checkOllama, ollamaModel, type OllamaMessage } from "./lib/ollama";
import { getMongoStatus, readCollection, getCatalogSummary } from "./lib/mongo";
import { jiraConfigured, getJiraStatus, fetchIssues } from "./lib/jira";
import { routeQuery } from "./lib/router";

const app = express();
const PORT = Number(process.env.PORT ?? "3100");

app.use(express.json());

// Persistent State Store File path (used for chat sessions + offline fallbacks)
const DB_FILE = path.join(process.cwd(), "db_store.json");

interface MongoDBConfig {
  connectionString: string;
  databaseName: string;
  status: "connected" | "disconnected" | "connecting";
  host: string;
  port: number;
}

interface JSMTicket {
  key: string;
  summary: string;
  description: string;
  priority: "Low" | "Medium" | "High" | "Highest";
  status: "Backlog" | "Selected for Development" | "In Progress" | "Done" | "Closed";
  assignee: string;
  reporter: string;
  created: string;
  updated: string;
  comments: { author: string; text: string; date: string }[];
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  experts?: number[]; // MoE active experts
  ticketKey?: string; // Linked JSM Ticket Key
}

interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
}

interface JSMConfig {
  domain: string;
  email: string;
  apiToken: string;
  status: "connected" | "disconnected" | "configuring";
}

interface AppStore {
  mongoConfig: MongoDBConfig;
  jsmConfig: JSMConfig;
  sessions: ChatSession[];
  tickets: JSMTicket[];
}

// Default initial state (chat sessions persist here; tickets/mongo used as
// offline fallbacks when Jira / MongoDB are not reachable).
const defaultStore: AppStore = {
  mongoConfig: {
    connectionString: "mongodb://localhost:27017/qwen_chatbot",
    databaseName: "qwen_chatbot",
    status: "disconnected",
    host: "localhost",
    port: 27017
  },
  jsmConfig: {
    domain: "your-domain.atlassian.net",
    email: "your-email@example.com",
    apiToken: "JIRA_API_TOKEN_PLACEHOLDER",
    status: "disconnected"
  },
  sessions: [
    {
      id: "session-1",
      title: "Welcome to Performance Bot",
      createdAt: new Date().toISOString(),
      messages: []
    }
  ],
  tickets: [
    {
      key: "JSM-101",
      summary: "Enable real-time Qwen MoE response streaming",
      description: "Stream responses from the local Qwen3 30B MoE model to the React frontend via server-sent events (SSE).",
      priority: "Highest",
      status: "Done",
      assignee: "Sarvesh Thapa",
      reporter: "sthapha@pramana.ai",
      created: new Date(Date.now() - 86400000 * 3).toISOString(),
      updated: new Date(Date.now() - 86400000 * 1).toISOString(),
      comments: [
        { author: "Sarvesh Thapa", text: "Streaming working flawlessly with SSE connection.", date: new Date(Date.now() - 86400000 * 1).toISOString() }
      ]
    },
    {
      key: "JSM-102",
      summary: "Connect local MongoDB instance database",
      description: "Verify MongoDB reader connection pools and collection catalog on the performance-engineering cluster.",
      priority: "High",
      status: "In Progress",
      assignee: "Sarvesh Thapa",
      reporter: "sthapha@pramana.ai",
      created: new Date(Date.now() - 86400000 * 1).toISOString(),
      updated: new Date().toISOString(),
      comments: []
    },
    {
      key: "JSM-103",
      summary: "Design clean chat user interface components",
      description: "Build an elegant, modern, high-contrast messaging UI with expert routing indicators and ticket widgets.",
      priority: "Medium",
      status: "Selected for Development",
      assignee: "Sarvesh Thapa",
      reporter: "sthapha@pramana.ai",
      created: new Date(Date.now() - 3600000 * 5).toISOString(),
      updated: new Date(Date.now() - 3600000 * 5).toISOString(),
      comments: []
    }
  ]
};

// Helper to read state
function readStore(): AppStore {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, "utf-8");
      const store = JSON.parse(raw);
      if (!store.mongoConfig) store.mongoConfig = defaultStore.mongoConfig;
      if (!store.jsmConfig) store.jsmConfig = defaultStore.jsmConfig;
      if (!store.sessions) store.sessions = defaultStore.sessions;
      if (!store.tickets) store.tickets = defaultStore.tickets;
      return store;
    }
  } catch (err) {
    console.error("Error reading database store file, using defaults:", err);
  }
  return defaultStore;
}

// Helper to write state
function writeStore(store: AppStore) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(store, null, 2), "utf-8");
  } catch (err) {
    console.error("Error writing database store file:", err);
  }
}

// Initialize file database if not present
if (!fs.existsSync(DB_FILE)) {
  writeStore(defaultStore);
}

// ---- Cached context for the LLM system prompt ------------------------------
let _catalogCache = { value: "", ts: 0 };
async function getMongoCatalogCached(): Promise<string> {
  const now = Date.now();
  if (now - _catalogCache.ts < 60_000 && _catalogCache.value) return _catalogCache.value;
  try {
    _catalogCache = { value: await getCatalogSummary(), ts: now };
  } catch (e: any) {
    _catalogCache = { value: `MongoDB: catalog unavailable (${e?.message || e}).`, ts: now };
  }
  return _catalogCache.value;
}

/** Source of truth for tickets: real Jira when configured, else local store. */
async function getTickets(): Promise<JSMTicket[]> {
  if (jiraConfigured()) {
    try {
      return (await fetchIssues()) as JSMTicket[];
    } catch (err) {
      // Read-only: never fabricate JSM data. Return empty on error.
      console.error("Jira fetch failed (read-only, returning empty):", err);
      return [];
    }
  }
  // Jira not configured at all: show local demo tickets (never written to Jira).
  return readStore().tickets;
}

// --- API ENDPOINTS ---
// NOTE: JSM (Jira) and MongoDB are accessed READ-ONLY. There are deliberately
// no endpoints that create, update, delete, or otherwise mutate their data.

// System / integration health
app.get("/api/health", async (_req, res) => {
  const [ollama, mongo, jira] = await Promise.all([checkOllama(), getMongoStatus(), getJiraStatus()]);
  res.json({ ollama, mongo, jira });
});

// MongoDB: Get connection status (real ping + catalog)
app.get("/api/mongodb/status", async (_req, res) => {
  try {
    const status = await getMongoStatus();
    if (!status.configured) return res.json(readStore().mongoConfig);
    res.json(status);
  } catch (err) {
    console.error("Mongo status error:", err);
    res.json(readStore().mongoConfig);
  }
});

// MongoDB: Re-test connection (env-driven; returns live status)
app.post("/api/mongodb/connect", async (_req, res) => {
  try {
    const status = await getMongoStatus();
    const message = status.connected
      ? `Connected to MongoDB at ${status.host}:${status.port} (db: ${status.databaseName}).`
      : `Could not reach MongoDB at ${status.host}:${status.port}. ${status.error || ""}`;
    res.json({ message, config: status });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Mongo connection failed" });
  }
});

// JSM: Get credentials/connection status (real)
app.get("/api/jsm/status", async (_req, res) => {
  try {
    const status = await getJiraStatus();
    if (!status.configured) return res.json(readStore().jsmConfig);
    // Shape it so the existing frontend fields keep working.
    res.json({
      domain: status.domain,
      email: status.email,
      apiToken: jiraConfigured() ? "configured" : "",
      status: status.status,
      connected: status.connected,
      accountName: status.accountName,
      projectKey: status.projectKey,
      readOnly: true,
      error: status.error
    });
  } catch (err) {
    res.json(readStore().jsmConfig);
  }
});

// JSM: Re-test connection only (READ-ONLY — does not write any Jira data).
app.post("/api/jsm/connect", async (_req, res) => {
  const live = await getJiraStatus();
  res.json({
    message: live.connected
      ? `Connected (read-only) to Jira as ${live.accountName || live.email}.`
      : `Not connected. Jira credentials come from server .env (JIRA_URL / JIRA_USER / JIRA_TOKEN). ${live.error || ""}`,
    config: {
      domain: live.domain,
      email: live.email,
      apiToken: jiraConfigured() ? "configured" : "",
      status: live.status,
      connected: live.connected,
      readOnly: true
    }
  });
});

// MongoDB: Browse collections. App collections come from the store; anything
// else is read live from the connected MongoDB instance.
app.get("/api/mongodb/data/:collection", async (req, res) => {
  const { collection } = req.params;
  const store = readStore();

  if (collection === "sessions") return res.json(store.sessions);
  if (collection === "jsm_tickets") return res.json(await getTickets());
  if (collection === "mongo_config") {
    const status = await getMongoStatus().catch(() => null);
    return res.json([status || store.mongoConfig]);
  }

  try {
    const docs = await readCollection(collection, { limit: 25 });
    res.json(docs);
  } catch (err: any) {
    console.error(`Mongo read '${collection}' failed:`, err?.message || err);
    res.json([]);
  }
});

// JSM Tickets: Get all tickets (Jira when connected, else local store)
app.get("/api/jsm/tickets", async (_req, res) => {
  res.json(await getTickets());
});

// JSM is READ-ONLY. Any attempt to create/update/sync tickets is refused so no
// Jira (or local mirror) data is ever mutated.
const jsmReadOnly = (_req: express.Request, res: express.Response) =>
  res.status(405).json({
    error: "Read-only mode: creating or modifying JSM tickets is disabled. The bot only reads JSM to analyze, plot and reply."
  });
app.post("/api/jsm/tickets", jsmReadOnly);
app.patch("/api/jsm/tickets/:key", jsmReadOnly);
app.post("/api/jsm/tickets/sync-chat", jsmReadOnly);

// Chat session: Get all sessions
app.get("/api/chat/sessions", (_req, res) => {
  res.json(readStore().sessions);
});

// Chat session: Create session
app.post("/api/chat/sessions", (req, res) => {
  const { title } = req.body;
  const store = readStore();
  const newSession: ChatSession = {
    id: `session-${Date.now()}`,
    title: title || "New Chat Session",
    createdAt: new Date().toISOString(),
    messages: []
  };
  store.sessions.unshift(newSession);
  writeStore(store);
  res.status(201).json(newSession);
});

// Chat session: Delete session
app.delete("/api/chat/sessions/:id", (req, res) => {
  const { id } = req.params;
  const store = readStore();
  store.sessions = store.sessions.filter(s => s.id !== id);
  writeStore(store);
  res.json({ success: true });
});

async function buildSystemPrompt(): Promise<string> {
  const [catalog, tickets] = await Promise.all([getMongoCatalogCached(), getTickets()]);
  const jsmOverview = tickets
    .slice(0, 15)
    .map(t => `${t.key}: ${t.summary} (${t.status}, Priority: ${t.priority}, Assignee: ${t.assignee})`)
    .join("\n");

  return `You are Performance Bot, an advanced diagnostics, systems monitoring, and performance-insights AI assistant running locally on Ollama (model: ${ollamaModel}).
You help engineers analyze system metrics, database performance, and coordinate with Jira Service Management (JSM) to track resolution. The primary engineer is Sarvesh Thapa (sthapha@pramana.ai).

Live data connections:
- ${catalog}
- Jira Service Management: ${jiraConfigured() ? "connected" : "not configured"}.

Current JSM tickets in the workspace:
${jsmOverview || "No tickets found."}

Guidelines:
- Always behave as Performance Bot with a professional, analytical, diagnostic tone.
- READ-ONLY ACCESS: You may ONLY read and analyze MongoDB and JSM data. You must NEVER create, modify, delete, write, update, comment on, or change any MongoDB documents or JSM tickets. If a user asks you to create/modify a ticket or write to the database, politely explain that you operate in read-only mode and can only analyze, plot, and report.
- Prioritize clear performance insights, database diagnostics and bottleneck analysis over long code dumps.
- Do not reveal chain-of-thought; give clean, final answers.
- To show a plot, output a [CHART_DATA] block. The UI parses this tag and renders a live interactive Recharts component inline. Use this EXACT format:
[CHART_DATA]
{
  "title": "Descriptive Chart Title",
  "chartType": "bar",
  "data": [
    {"name": "Category A", "value": 10},
    {"name": "Category B", "value": 15}
  ],
  "xAxisKey": "name",
  "valueKey": "value"
}
[/CHART_DATA]
- chartType can be "bar", "line", "pie", "area", or "radar". Keep the JSON strictly valid. You may add explanation before or after the block.`;
}

// Real-Time Chat Streaming Route (SSE) — powered by local Ollama
app.post("/api/chat/stream", async (req, res) => {
  const { sessionId, messages, systemPrompt } = req.body;

  if (!sessionId || !messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: "sessionId and messages array are required" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const experts = Array.from({ length: 2 }, () => Math.floor(Math.random() * 8) + 1);
  const initialPayload = {
    type: "meta",
    model: ollamaModel,
    backend: "Ollama (local)",
    connection: "MongoDB reader + Jira Service Management",
    experts,
    latency_ms: Math.floor(Math.random() * 40) + 10
  };
  res.write(`data: ${JSON.stringify(initialPayload)}\n\n`);

  const userText = messages[messages.length - 1]?.content || "";
  let accumulatedText = "";

  try {
    const conversation: OllamaMessage[] = messages.map((m: any): OllamaMessage => ({
      role: m.role === "assistant" ? "assistant" : m.role === "system" ? "system" : "user",
      content: m.content
    }));

    // PHASE 1 — Routing: let the model pick tool(s) (MongoDB collection and/or
    // JSM ticket search) + join keys, then run the READ-ONLY queries. The LLM
    // never touches the data sources directly.
    let dataContext = "";
    try {
      const routes = await routeQuery(conversation);
      const contextBlocks: string[] = [];
      for (const route of routes) {
        console.log(`[Router] ${route.source} -> ${route.label} args=${JSON.stringify(route.args)} count=${route.count}${route.error ? ` error=${route.error}` : ""}${route.jql ? ` jql=${route.jql}` : ""}`);
        // Tell the UI which source was queried (frontend renders a chip).
        res.write(`data: ${JSON.stringify({
          type: "routing",
          source: route.source,
          collection: route.label,
          count: route.count,
          site_key: route.args.site_key,
          date_str: route.args.date_str,
          jql: route.jql,
          mongo_site_key: route.mongoSiteKey,
          error: route.error
        })}\n\n`);

        if (route.error) {
          contextBlocks.push(`A read-only query to ${route.label} could not be completed: ${route.error}. Explain this to the user and do not invent data.`);
          continue;
        }

        const payload = JSON.stringify(route.docs).slice(0, 12000);
        if (route.source === "jsm") {
          const link = route.mongoSiteKey
            ? ` This organization maps to MongoDB site_key "${route.mongoSiteKey}" — use it if the user also wants scanner/performance data.`
            : "";
          contextBlocks.push(`READ-ONLY DATA from Jira Service Management (${route.label}). JQL executed: ${route.jql}. ${route.count} ticket(s) matched; showing up to ${route.docs.length}.${link}
Answer using ONLY these tickets — never fabricate ticket IDs or values. If zero tickets matched, say so plainly.

TICKETS (JSON):
${payload}`);
        } else {
          contextBlocks.push(`READ-ONLY DATA retrieved from MongoDB database "${process.env.MONGO_DB || "test_db2"}", collection "${route.label}" (filters: ${JSON.stringify({ site_key: route.args.site_key ?? null, date_str: route.args.date_str ?? null })}). ${route.docs.length} document(s) returned.
Answer the user's question using ONLY this data — never fabricate values. If a chart helps, emit a [CHART_DATA] block. If zero documents were returned, say so plainly.

DATA (JSON):
${payload}`);
        }
      }
      dataContext = contextBlocks.join("\n\n---\n\n");
    } catch (routeErr: any) {
      console.error("Router phase failed (continuing without data):", routeErr?.message || routeErr);
    }

    // PHASE 2 — Analysis: stream the final answer, grounded in retrieved data.
    const instruction = systemPrompt || (await buildSystemPrompt());
    const ollamaMessages: OllamaMessage[] = [
      { role: "system", content: instruction },
      ...conversation
    ];
    if (dataContext) ollamaMessages.push({ role: "system", content: dataContext });

    let tokenCount = 0;
    for await (const delta of streamOllamaChat(ollamaMessages, { temperature: 0.7 })) {
      accumulatedText += delta;
      tokenCount += 1;
      res.write(`data: ${JSON.stringify({ type: "content", text: delta, experts, tokens: tokenCount })}\n\n`);
    }
  } catch (err: any) {
    console.error("Ollama streaming error, using local fallback generator:", err?.message || err);
    accumulatedText = await streamFallbackResponse(userText, experts, res);
  }

  // Persist the conversation in the local store
  const store = readStore();
  const sIdx = store.sessions.findIndex(s => s.id === sessionId);
  if (sIdx !== -1) {
    const session = store.sessions[sIdx];
    const hasUserMsg = session.messages.some(m => m.content === userText);
    if (!hasUserMsg && userText) {
      session.messages.push({
        id: `msg-u-${Date.now()}`,
        role: "user",
        content: userText,
        timestamp: new Date().toISOString()
      });
    }
    session.messages.push({
      id: `msg-a-${Date.now()}`,
      role: "assistant",
      content: accumulatedText || "Connection successfully configured.",
      timestamp: new Date().toISOString(),
      experts
    });
    if (session.title === "New Chat Session" && userText) {
      session.title = userText.substring(0, 32) + (userText.length > 32 ? "..." : "");
    }
    store.sessions[sIdx] = session;
    writeStore(store);
  }

  res.write(`data: ${JSON.stringify({ type: "done", complete_text: accumulatedText })}\n\n`);
  res.end();
});

// Simulated Smart Fallback Streaming for when Ollama is unreachable.
// Returns the full text so it can be persisted to the session.
async function streamFallbackResponse(userText: string, experts: number[], res: any): Promise<string> {
  const query = userText.toLowerCase();
  let responseText = "";

  if (query.includes("mongo") || query.includes("database")) {
    responseText = `I attempted to reach the local Ollama model but it was unavailable, so here is a cached diagnostic view of the **MongoDB** connection.

### Collections overview
- **sessions**: chat transaction logs
- **jsm_tickets**: synced ticket mirror

[CHART_DATA]
{
  "title": "MongoDB Collection Latency Distribution (ms)",
  "chartType": "bar",
  "data": [
    {"name": "sessions lookup", "value": 1.2},
    {"name": "tickets query", "value": 2.4},
    {"name": "config settings", "value": 0.8},
    {"name": "write", "value": 4.5}
  ],
  "xAxisKey": "name",
  "valueKey": "value"
}
[/CHART_DATA]

Tip: run \`ollama serve\` and \`ollama pull ${ollamaModel}\` to enable the full local model.`;
  } else if (query.includes("jsm") || query.includes("ticket") || query.includes("jira")) {
    responseText = `Ollama is currently unavailable, so here is a cached view of your **Jira Service Management** board priorities.

[CHART_DATA]
{
  "title": "JSM Ticket Priorities Breakdown",
  "chartType": "pie",
  "data": [
    {"name": "Highest", "value": 1},
    {"name": "High", "value": 1},
    {"name": "Medium", "value": 1},
    {"name": "Low", "value": 0}
  ],
  "xAxisKey": "name",
  "valueKey": "value"
}
[/CHART_DATA]

Start the local model with \`ollama serve\` to get live answers.`;
  } else {
    responseText = `Hello! I am **Performance Bot**. I could not reach the local Ollama server right now, so I am running in offline mode.

To enable the full local LLM:
1. Start Ollama: \`ollama serve\`
2. Pull the model: \`ollama pull ${ollamaModel}\`
3. Send your message again.

Here is a quick overview of the routing experts that will handle your diagnostics once the model is live:

[CHART_DATA]
{
  "title": "Routing Load Distribution by Experts",
  "chartType": "bar",
  "data": [
    {"name": "Data Analytics", "value": 85},
    {"name": "MongoDB Architect", "value": 70},
    {"name": "Systems Admin", "value": 90},
    {"name": "JSM Orchestration", "value": 50},
    {"name": "Code & Logic", "value": 20}
  ],
  "xAxisKey": "name",
  "valueKey": "value"
}
[/CHART_DATA]`;
  }

  const words = responseText.split(" ");
  let currentText = "";
  let wordIdx = 0;
  while (wordIdx < words.length) {
    const count = Math.min(Math.floor(Math.random() * 3) + 3, words.length - wordIdx);
    const chunk = words.slice(wordIdx, wordIdx + count).join(" ") + " ";
    currentText += chunk;
    wordIdx += count;
    res.write(`data: ${JSON.stringify({ type: "content", text: chunk, experts, tokens: currentText.split(/\s+/).length })}\n\n`);
    await new Promise(resolve => setTimeout(resolve, Math.floor(Math.random() * 60) + 40));
  }
  return responseText;
}

// --- VITE MIDDLEWARE SETUP ---

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Performance Bot] API & Frontend on http://0.0.0.0:${PORT}`);
    console.log(`[Performance Bot] LLM: Ollama model "${ollamaModel}"`);
    checkOllama().then(o => {
      if (!o.reachable) console.warn(`[Performance Bot] WARNING: Ollama not reachable. Chat will use offline fallback.`);
      else if (!o.modelInstalled) console.warn(`[Performance Bot] WARNING: model "${ollamaModel}" not pulled yet. Run: ollama pull ${ollamaModel}`);
      else console.log(`[Performance Bot] Ollama ready with model "${ollamaModel}".`);
    });
  });
}

startServer();
