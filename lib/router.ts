/**
 * Query routing layer.
 *
 * Qwen acts purely as a SMART ROUTER: given the user's question it emits a
 * single constrained tool call (query_test_db2) picking a collection + the
 * canonical join keys. This module then executes the READ-ONLY MongoDB query
 * and hands the documents back to the caller for analysis. The LLM never
 * writes SQL/Mongo operators itself and never mutates data.
 */

import { ollamaChatWithTools, type OllamaMessage } from "./ollama";
import { queryCollection } from "./mongo";
import { queryJsmTickets, jiraConfigured, type JsmQueryResult } from "./jira";

const QUERY_DB = process.env.MONGO_DB || "test_db2";

// Whitelisted, queryable collections (the "dropdown menu" the LLM must pick from).
export const COLLECTION_ENUM = [
  "scanner_stoppages",
  "raw_error_logs",
  "Error_counts",
  "load_time_analysis",
  "regression_metrics",
  "slide_count_values",
  "scanner_config",
  "scan_performance_log_statistics_detailed",
  "scanners"
];

// Lean router system prompt: table of contents + join keys + strict rules.
export const ROUTER_SYSTEM_PROMPT = `You are a strict data orchestration agent. Decide whether the user's question needs data and, if so, call the appropriate tool. You may call more than one tool when a question spans both operational data and customer tickets.

=========================================
1. MONGODB RULES (${QUERY_DB} — scanner performance data)
=========================================
- Tool: query_test_db2
- Always use \`site_key\` (format: customer--location--NNN) and \`date_str\` (YYYY-MM-DD) for operational joins. Only include them if the user provides or clearly implies them.
- Scanner hardware/config -> \`scanners\` or \`scanner_config\`.
- Downtime, stoppages, gaps -> \`scanner_stoppages\`.
- Errors -> \`raw_error_logs\` or \`Error_counts\`.
- Slide throughput/counts -> \`slide_count_values\`.
- Load times -> \`load_time_analysis\`; regression -> \`regression_metrics\`; detailed scan performance -> \`scan_performance_log_statistics_detailed\`.

=========================================
2. JIRA SERVICE MANAGEMENT (JSM) RULES
=========================================
- Tool: query_jsm_tickets
- Use this when a user asks about customer tickets, issues raised by sites, or dispatch/finding correlations.
- Never guess ticket IDs (like PRCS-1234) unless the user provides them.
- Pass the human-readable site name directly to the tool; the backend translates it to the Jira Organization.

GENERAL:
- Everything is READ-ONLY. Only read data to analyze it. Never create, update, or delete.
- If the question is general conversation (greetings, capabilities) and needs no data, do NOT call any tool.`;

// Tool schema — constrains the model to a menu of valid options.
export const TOOLS_SCHEMA = [
  {
    type: "function",
    function: {
      name: "query_test_db2",
      description: "Query scanner performance metrics, errors, stoppages, and slide counts from the read-only MongoDB database.",
      parameters: {
        type: "object",
        properties: {
          collection: {
            type: "string",
            enum: COLLECTION_ENUM,
            description: "The MongoDB collection to read from."
          },
          site_key: {
            type: "string",
            description: "The canonical customer--location--NNN identifier (optional)."
          },
          date_str: {
            type: "string",
            description: "Date filter in YYYY-MM-DD format (optional)."
          },
          query_intent: {
            type: "string",
            description: "Brief summary of the specific field/metric to look for, e.g. 'find E-300 errors'."
          }
        },
        required: ["collection"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "query_jsm_tickets",
      description: "Query Jira Service Management (JSM) for customer tickets based on site, scanner, or keywords.",
      parameters: {
        type: "object",
        properties: {
          raw_site_name: {
            type: "string",
            description: "The name of the site or customer (e.g., 'IMH', 'Moffitt', 'Cleveland'). Leave blank to search all sites."
          },
          scanner_id: {
            type: "string",
            description: "The exact scanner or cluster ID to look for (e.g., 'CS004_S3', 'C1S1')."
          },
          keywords: {
            type: "string",
            description: "The error or issue keyword to search for (e.g., 'pusher motor', 'robotic arm')."
          },
          date_from: {
            type: "string",
            description: "Start date in YYYY-MM-DD format."
          }
        }
      }
    }
  }
];

export interface RouteResult {
  source: "mongo" | "jsm";
  label: string;
  args: Record<string, any>;
  docs: any[];
  count: number;
  jql?: string;
  mongoSiteKey?: string | null;
  error?: string;
}

/**
 * Ask the router LLM which tool(s) to call, then execute the read-only
 * query/queries. Returns [] when the model decides no data access is needed.
 */
export async function routeQuery(conversation: OllamaMessage[]): Promise<RouteResult[]> {
  const messages: OllamaMessage[] = [
    { role: "system", content: ROUTER_SYSTEM_PROMPT },
    ...conversation
  ];

  const { toolCalls } = await ollamaChatWithTools(messages, TOOLS_SCHEMA, { temperature: 0.1 });
  if (!toolCalls.length) return [];

  const results: RouteResult[] = [];
  for (const call of toolCalls) {
    if (call.name === "query_test_db2") {
      results.push(await runMongoTool(call.arguments));
    } else if (call.name === "query_jsm_tickets" && jiraConfigured()) {
      results.push(await runJsmTool(call.arguments));
    }
  }
  return results;
}

async function runMongoTool(rawArgs: Record<string, any>): Promise<RouteResult> {
  const collection = String(rawArgs.collection || "");
  const args = {
    site_key: rawArgs.site_key ? String(rawArgs.site_key) : undefined,
    date_str: rawArgs.date_str ? String(rawArgs.date_str) : undefined,
    query_intent: rawArgs.query_intent ? String(rawArgs.query_intent) : undefined
  };
  if (!COLLECTION_ENUM.includes(collection)) {
    return { source: "mongo", label: collection || "unknown", args, docs: [], count: 0, error: `Collection "${collection}" is not permitted.` };
  }
  try {
    const docs = await queryCollection(collection, {
      site_key: args.site_key,
      date_str: args.date_str,
      limit: 50,
      dbName: QUERY_DB
    });
    return { source: "mongo", label: collection, args, docs, count: docs.length };
  } catch (err: any) {
    return { source: "mongo", label: collection, args, docs: [], count: 0, error: err?.message || String(err) };
  }
}

async function runJsmTool(rawArgs: Record<string, any>): Promise<RouteResult> {
  const args = {
    raw_site_name: rawArgs.raw_site_name ? String(rawArgs.raw_site_name) : undefined,
    scanner_id: rawArgs.scanner_id ? String(rawArgs.scanner_id) : undefined,
    keywords: rawArgs.keywords ? String(rawArgs.keywords) : undefined,
    date_from: rawArgs.date_from ? String(rawArgs.date_from) : undefined
  };
  const result: JsmQueryResult = await queryJsmTickets(args);
  if (result.status === "error") {
    return { source: "jsm", label: "Jira JSM", args, docs: [], count: 0, jql: result.jql, error: result.message };
  }
  return {
    source: "jsm",
    label: `Jira JSM${result.organization && result.organization !== "All" ? ` (${result.organization})` : ""}`,
    args,
    docs: result.data || [],
    count: result.ticketsFound ?? (result.data?.length || 0),
    jql: result.jql,
    mongoSiteKey: result.mongoSiteKey ?? null
  };
}
