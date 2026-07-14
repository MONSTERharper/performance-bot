/**
 * Jira Service Management (Atlassian Cloud) REST v3 client — READ ONLY.
 *
 * This module NEVER creates, updates, transitions, comments on, or deletes any
 * Jira data. It only reads issues so the bot can analyze, plot, and reply.
 * All calls degrade gracefully; callers should catch errors.
 */

import fs from "fs";
import path from "path";

const RAW_URL = process.env.JIRA_URL || "";
const BASE_URL = RAW_URL.replace(/\/$/, "");
const USER = process.env.JIRA_USER || "";
const TOKEN = process.env.JIRA_TOKEN || "";
const PROJECT_KEY = process.env.JIRA_PROJECT_KEY || "";

// JSM search scoping (mirrors the strict JQL base; override via .env).
const SEARCH_PROJECTS = (process.env.JIRA_PROJECTS || "PRCS,TPS")
  .split(",").map((p) => p.trim()).filter(Boolean);
const EXCLUDED_TYPES = (process.env.JIRA_EXCLUDED_TYPES || "New Feature,Service Record")
  .split(",").map((t) => t.trim()).filter(Boolean);

export type Priority = "Low" | "Medium" | "High" | "Highest";
export type TicketStatus = "Backlog" | "Selected for Development" | "In Progress" | "Done" | "Closed";

export interface Ticket {
  key: string;
  summary: string;
  description: string;
  priority: Priority;
  status: TicketStatus;
  assignee: string;
  reporter: string;
  created: string;
  updated: string;
  comments: { author: string; text: string; date: string }[];
}

export function jiraConfigured(): boolean {
  return Boolean(BASE_URL && USER && TOKEN);
}

function authHeader(): string {
  return "Basic " + Buffer.from(`${USER}:${TOKEN}`).toString("base64");
}

/** Read-only GET helper. This client only ever issues GET requests. */
async function jiraGet(path: string): Promise<Response> {
  return fetch(`${BASE_URL}${path}`, {
    method: "GET",
    headers: {
      Authorization: authHeader(),
      Accept: "application/json"
    }
  });
}

export interface JiraStatus {
  configured: boolean;
  connected: boolean;
  domain: string;
  email: string;
  status: "connected" | "disconnected" | "configuring";
  projectKey: string;
  readOnly: true;
  accountName?: string;
  error?: string;
}

export async function getJiraStatus(): Promise<JiraStatus> {
  const domain = BASE_URL.replace(/^https?:\/\//, "");
  const base: JiraStatus = {
    configured: jiraConfigured(),
    connected: false,
    domain,
    email: USER,
    status: "disconnected",
    projectKey: PROJECT_KEY,
    readOnly: true
  };
  if (!jiraConfigured()) return { ...base, status: "configuring" };

  try {
    // Try /myself for the account name (nice-to-have).
    let accountName: string | undefined;
    const meRes = await jiraGet("/rest/api/3/myself");
    if (meRes.ok) {
      const me: any = await meRes.json();
      accountName = me?.displayName || me?.emailAddress;
      return { ...base, connected: true, status: "connected", accountName };
    }

    // Some tokens can run JQL but not hit /myself. Fall back to a bounded
    // search (what the app actually uses) to determine real connectivity.
    const scope = PROJECT_KEY
      ? `project = "${PROJECT_KEY}"`
      : SEARCH_PROJECTS.length
        ? `project IN (${SEARCH_PROJECTS.join(", ")})`
        : `created >= -30d`;
    const probe = await jiraGet(`/rest/api/3/search/jql?jql=${encodeURIComponent(scope)}&maxResults=1`);
    if (probe.ok) {
      return { ...base, connected: true, status: "connected" };
    }
    return { ...base, error: `HTTP ${meRes.status}` };
  } catch (err: any) {
    return { ...base, error: err?.message || String(err) };
  }
}

const FIELDS = ["summary", "description", "priority", "status", "assignee", "reporter", "created", "updated", "comment"];

/** Run a JQL search (read-only). Tries the current /search/jql, falls back to legacy /search. */
async function searchJql(jql: string, maxResults = 50): Promise<any[]> {
  const qs = `jql=${encodeURIComponent(jql)}&maxResults=${maxResults}&fields=${FIELDS.join(",")}`;
  let res = await jiraGet(`/rest/api/3/search/jql?${qs}`);
  if (res.status === 404 || res.status === 410) {
    res = await jiraGet(`/rest/api/3/search?${qs}`);
  }
  if (!res.ok) {
    throw new Error(`Jira search failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  const data: any = await res.json();
  return data?.issues || [];
}

/** Fetch recent issues (optionally scoped to the configured project). Read-only. */
export async function fetchIssues(maxResults = 50): Promise<Ticket[]> {
  // Jira Cloud rejects unbounded JQL ("add a search restriction"), so always
  // scope the board: to the configured project, else the search projects.
  const jql = PROJECT_KEY
    ? `project = "${PROJECT_KEY}" ORDER BY updated DESC`
    : SEARCH_PROJECTS.length
      ? `project IN (${SEARCH_PROJECTS.join(", ")}) ORDER BY updated DESC`
      : `created >= -90d ORDER BY updated DESC`;
  const issues = await searchJql(jql, maxResults);
  return issues.map(mapIssue);
}

// ---- Organization resolution (site name -> Jira Organization) --------------

interface OrgEntry { id: string; name: string; }
let _orgsCache: OrgEntry[] | null = null;
let _orgRefCache: Record<string, string> | null = null;
let _siteKeyByOrg: Record<string, string> | null = null;

/**
 * Optional roster file (org_reference.json). Supports two shapes:
 *   1. Simple:  { "alias or site name": "Exact Jira Org Name" }
 *   2. Rich:    { "Name": { "jira_org": "...", "mongo_site_key": "..." | null } }
 * The entry key, the jira_org, and any non-null mongo_site_key all become
 * aliases that resolve to the entry's Jira Organization. The org -> site_key
 * link is also captured so JSM tickets can be tied back to MongoDB data.
 */
function loadOrgReference(): Record<string, string> {
  if (_orgRefCache) return _orgRefCache;
  const file = path.join(process.cwd(), "org_reference.json");
  const map: Record<string, string> = {};
  const siteKeyByOrg: Record<string, string> = {};
  const aliases: Array<[string, string]> = []; // non-key aliases, added last
  try {
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, "utf-8"));
      for (const [key, val] of Object.entries(raw)) {
        if (key.startsWith("_")) continue; // skip _comment
        if (typeof val === "string") {
          map[key] = val;
        } else if (val && typeof val === "object") {
          const org = String((val as any).jira_org || key);
          map[key] = org; // direct keys always win
          // Accept mongo_site_key (new) or mongo (legacy) as an alias.
          const site = (val as any).mongo_site_key ?? (val as any).mongo;
          if (typeof site === "string" && site.trim() && site !== "No Match Found") {
            aliases.push([site, org]);
            siteKeyByOrg[org.toLowerCase()] = site;
          }
        }
      }
      for (const [alias, org] of aliases) {
        if (!(alias in map)) map[alias] = org;
      }
    }
  } catch {
    // ignore malformed roster
  }
  _orgRefCache = map;
  _siteKeyByOrg = siteKeyByOrg;
  return map;
}

/** MongoDB site_key linked to a Jira Organization (from the roster), if any. */
export function siteKeyForOrg(org: string): string | null {
  if (!_siteKeyByOrg) loadOrgReference();
  return _siteKeyByOrg![org.toLowerCase()] || null;
}

/** Fetch JSM organizations (paginated). Read-only. */
async function fetchOrganizations(): Promise<OrgEntry[]> {
  if (_orgsCache) return _orgsCache;
  const orgs: OrgEntry[] = [];
  let start = 0;
  while (start <= 500) {
    const res = await jiraGet(`/rest/servicedeskapi/organization?start=${start}&limit=50`);
    if (!res.ok) throw new Error(`Organizations lookup failed (${res.status})`);
    const data: any = await res.json();
    const values: any[] = data?.values || [];
    values.forEach((o) => orgs.push({ id: String(o.id), name: o.name }));
    if (data?.isLastPage || values.length === 0) break;
    start += 50;
  }
  _orgsCache = orgs;
  return orgs;
}

export type OrgMatch = "EXACT" | "PARTIAL" | "NO MATCH" | "UNAVAILABLE";

/**
 * Safely translate a human site/customer name to a Jira Organization.
 * Checks the optional roster file first, then live JSM organizations.
 */
export async function resolveOrg(rawSite: string): Promise<{ org: string; matchType: OrgMatch }> {
  const raw = rawSite.trim().toLowerCase();
  if (!raw) return { org: "", matchType: "NO MATCH" };

  // 1. Roster file (ORG_REFERENCE equivalent)
  const ref = loadOrgReference();
  for (const [alias, org] of Object.entries(ref)) {
    if (alias.toLowerCase() === raw) return { org, matchType: "EXACT" };
  }
  for (const [alias, org] of Object.entries(ref)) {
    const a = alias.toLowerCase();
    if (a.includes(raw) || raw.includes(a)) return { org, matchType: "PARTIAL" };
  }

  // 2. Live JSM organizations
  let orgs: OrgEntry[];
  try {
    orgs = await fetchOrganizations();
  } catch {
    return { org: "", matchType: "UNAVAILABLE" };
  }
  const exact = orgs.find((o) => o.name.toLowerCase() === raw);
  if (exact) return { org: exact.name, matchType: "EXACT" };
  const partial = orgs.find((o) => o.name.toLowerCase().includes(raw) || raw.includes(o.name.toLowerCase()));
  if (partial) return { org: partial.name, matchType: "PARTIAL" };
  // token overlap
  const rawTokens = raw.split(/[^a-z0-9]+/).filter(Boolean);
  const tokenMatch = orgs.find((o) => {
    const ot = o.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return rawTokens.some((t) => ot.includes(t));
  });
  if (tokenMatch) return { org: tokenMatch.name, matchType: "PARTIAL" };
  return { org: "", matchType: "NO MATCH" };
}

export interface JsmQueryArgs {
  raw_site_name?: string;
  scanner_id?: string;
  keywords?: string;
  date_from?: string;
}

export interface JsmQueryResult {
  status: "success" | "error";
  jql?: string;
  ticketsFound?: number;
  organization?: string;
  mongoSiteKey?: string | null;
  data?: Partial<Ticket>[];
  message?: string;
}

/** Escape a value for safe use inside a JQL double-quoted string. */
function jqlSafe(value: string): string {
  return value.replace(/["\\]/g, " ").trim();
}

/**
 * READ-ONLY JSM ticket search. The LLM supplies raw intent; this builds a
 * constrained JQL (fixed projects/types, org-mapped site) and fetches issues.
 */
export async function queryJsmTickets(args: JsmQueryArgs): Promise<JsmQueryResult> {
  if (!jiraConfigured()) return { status: "error", message: "Jira is not configured on the server." };

  const projects = SEARCH_PROJECTS.join(", ");
  const excluded = EXCLUDED_TYPES.map((t) => `"${t}"`).join(", ");

  let jql = `project IN (${projects}) AND type NOT IN (${excluded})`;
  // Only constrain by date when the model/user actually supplies one.
  if (args.date_from && args.date_from.trim()) {
    jql += ` AND created >= "${jqlSafe(args.date_from)}"`;
  }
  let organization = "All";
  const notes: string[] = [];

  if (args.raw_site_name) {
    const { org, matchType } = await resolveOrg(args.raw_site_name);
    if (matchType === "NO MATCH") {
      return { status: "error", message: `Could not map '${args.raw_site_name}' to a valid Jira Organization in the roster.` };
    }
    if (matchType === "UNAVAILABLE") {
      // Organizations API not reachable — degrade to a text search on the site name.
      notes.push(`Org directory unavailable; searched site name '${args.raw_site_name}' as free text instead.`);
    } else {
      organization = org;
      jql += ` AND organizations = "${jqlSafe(org)}"`;
    }
  }

  const texts: string[] = [];
  if (args.raw_site_name && organization === "All") texts.push(args.raw_site_name);
  if (args.keywords) texts.push(args.keywords);
  if (args.scanner_id) texts.push(args.scanner_id);
  if (texts.length) jql += ` AND text ~ "${jqlSafe(texts.join(" "))}"`;

  jql += " ORDER BY created DESC";

  try {
    const issues = await searchJql(jql, 50);
    const data = issues.slice(0, 5).map((i) => {
      const t = mapIssue(i);
      return {
        key: t.key,
        summary: t.summary,
        status: t.status,
        priority: t.priority,
        assignee: t.assignee,
        created: t.created,
        description: t.description.slice(0, 600)
      };
    });
    return {
      status: "success",
      jql,
      ticketsFound: issues.length,
      organization,
      mongoSiteKey: organization !== "All" ? siteKeyForOrg(organization) : null,
      data,
      message: notes.join(" ") || undefined
    };
  } catch (e: any) {
    return { status: "error", jql, message: `Jira API failure: ${e?.message || e}` };
  }
}

// ---- mapping helpers (read-only) -------------------------------------------

function mapIssue(issue: any): Ticket {
  const f = issue.fields || {};
  return {
    key: issue.key,
    summary: f.summary || "(no summary)",
    description: fromADF(f.description),
    priority: mapPriority(f.priority?.name),
    status: mapStatus(f.status),
    assignee: f.assignee?.displayName || "Unassigned",
    reporter: f.reporter?.emailAddress || f.reporter?.displayName || "Unknown",
    created: f.created || new Date().toISOString(),
    updated: f.updated || new Date().toISOString(),
    comments: (f.comment?.comments || []).map((c: any) => ({
      author: c.author?.displayName || "Unknown",
      text: fromADF(c.body),
      date: c.created || new Date().toISOString()
    }))
  };
}

function mapPriority(name?: string): Priority {
  switch ((name || "").toLowerCase()) {
    case "highest":
    case "critical":
    case "blocker":
      return "Highest";
    case "high":
      return "High";
    case "low":
    case "lowest":
    case "trivial":
      return "Low";
    default:
      return "Medium";
  }
}

function mapStatus(status: any): TicketStatus {
  const category = (status?.statusCategory?.key || "").toLowerCase();
  const name = (status?.name || "").toLowerCase();
  if (name.includes("selected")) return "Selected for Development";
  if (name.includes("closed")) return "Closed";
  if (category === "done" || name.includes("done") || name.includes("resolved")) return "Done";
  if (category === "indeterminate" || name.includes("progress") || name.includes("review")) return "In Progress";
  return "Backlog";
}

/** Extract plain text from an Atlassian Document Format node. */
function fromADF(node: any): string {
  if (!node) return "";
  if (typeof node === "string") return node;
  let out = "";
  const walk = (n: any) => {
    if (!n) return;
    if (typeof n.text === "string") out += n.text;
    if (n.type === "hardBreak") out += "\n";
    if (Array.isArray(n.content)) {
      n.content.forEach(walk);
      if (["paragraph", "heading", "bulletList", "orderedList", "listItem", "codeBlock"].includes(n.type)) out += "\n";
    }
  };
  walk(node);
  return out.trim();
}
