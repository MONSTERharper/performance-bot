# Performance Bot Engine

A React 19 + Vite frontend and an Express backend for a local "Performance Bot"
diagnostics assistant. The bot runs entirely on a **local Ollama LLM** and
connects to a real **MongoDB** instance and **Jira Service Management (JSM)**.

## Architecture

```
React (Vite) SPA  ──►  Express server (server.ts)  ──►  Ollama  (local LLM, SSE streaming)
                                                   ──►  MongoDB (read-only data source)
                                                   ──►  Jira    (JSM tickets, REST v3)
```

- Chat streams over Server-Sent Events from `/api/chat/stream`.
- Integration code lives in `lib/ollama.ts`, `lib/mongo.ts`, `lib/jira.ts`.
- Chat sessions persist to a local `db_store.json`; tickets/mongo data come from
  the live services, with the JSON store used as an offline fallback.

## Prerequisites

- **Node.js 18+** (tested on Node 22)
- **[Ollama](https://ollama.com)** running locally
- Network access to the MongoDB and Jira instances (see `.env`)

## 1. Install the LLM

The app uses **exactly one model** for everything (both the routing pass and
the analysis/answer pass): **Qwen3 32B** (dense, ~20 GB at Q4). Pull it once:

```bash
ollama serve            # if not already running
ollama pull qwen3:32b
```

Ollama automatically runs it as a **hybrid GPU + CPU** model: it loads as many
layers as fit into GPU VRAM and keeps the rest in system RAM. On a 12 GB VRAM +
large RAM machine, part of the model lives in VRAM and the remainder in RAM —
no extra flags needed. To pin the GPU layer count manually, set `OLLAMA_NUM_GPU`
in `.env` (blank = auto).

## 2. Configure environment

Copy the template and fill in credentials (already populated in `.env`):

```bash
cp .env.example .env
```

| Variable | Purpose |
|----------|---------|
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | Local Ollama server + model tag |
| `MONGO_HOST` / `MONGO_PORT` / `MONGO_USERNAME` / `MONGO_PASSWORD` / `MONGO_AUTH_SOURCE` / `MONGO_DB` | MongoDB reader connection |
| `JIRA_URL` / `JIRA_USER` / `JIRA_TOKEN` | Atlassian Cloud REST auth |
| `JIRA_PROJECT_KEY` | Optional: scope the ticket board to one project |
| `JIRA_PROJECTS` / `JIRA_EXCLUDED_TYPES` | Scope for the `query_jsm_tickets` search tool |

> `.env` is gitignored. Do not commit real secrets.

## 3. Install & run

```bash
npm install
npm run dev        # http://localhost:3100
```

Production build:

```bash
npm run build
npm start
```

## Health check

Visit `http://localhost:3100/api/health` to see live Ollama, MongoDB, and Jira
connection status. (Port is configurable via `PORT` in `.env`.)

## Read-only access (important)

MongoDB and Jira Service Management are accessed **strictly read-only**. The app
only reads them to analyze, plot, and reply. It **never** creates, updates,
deletes, comments on, or otherwise changes any MongoDB document or JSM ticket:

- The Jira client (`lib/jira.ts`) issues **GET requests only**. All write
  functions were removed.
- The ticket create/edit/comment/sync endpoints return `405` (disabled).
- MongoDB uses a reader account and only runs `find`/`list` operations.
- `JIRA_PROJECT_KEY` is optional and only scopes *which* project's issues are
  read.

## Smart routing (tool calling)

The LLM acts as a **read-only router** (`lib/router.ts`). Before answering, it
may call one or both tools; the backend runs the query and feeds results back:

- `query_test_db2` — reads a whitelisted MongoDB collection (with optional
  `site_key` / `date_str` join keys).
- `query_jsm_tickets` — searches JSM. The model supplies raw intent
  (`raw_site_name`, `scanner_id`, `keywords`, `date_from`); the backend maps the
  site to a Jira **Organization** and builds a constrained JQL over
  `JIRA_PROJECTS`, then fetches the top matching tickets. The date filter is
  applied only when the user supplies one.

Site → Organization mapping is resolved from an optional `org_reference.json`
(project root — see `org_reference.example.json`), falling back to the live JSM
organization directory. If a site can't be mapped, the tool reports it rather
than guessing.

## Notes

- If Ollama is unreachable, chat degrades to an offline canned response so the
  UI keeps working.
