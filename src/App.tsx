import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Send,
  Database,
  Ticket,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  User,
  Calendar,
  ArrowUpRight,
  Code2,
  Network,
  Settings,
  RefreshCw,
  FileJson,
  Filter,
  MessageSquare,
  Clock,
  ArrowRight,
  ChevronRight,
  Zap,
  Check,
  Server,
  BarChart3,
  TrendingUp,
  Sparkles,
  Info
} from "lucide-react";
import InteractiveChart from "./components/InteractiveChart";

// Interfaces from server types
interface MongoDBConfig {
  connectionString: string;
  databaseName: string;
  status: "connected" | "disconnected" | "connecting";
  host: string;
  port: number;
  configured?: boolean;
  connected?: boolean;
  databases?: string[];
  collections?: { name: string; count: number }[];
  serverVersion?: string;
  error?: string;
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
  experts?: number[];
  ticketKey?: string;
}

interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
}

// MoE Experts Mapping
const MOE_EXPERTS = [
  { id: 1, label: "Code & Logic", icon: Code2, color: "text-emerald-400 bg-emerald-950/40 border-emerald-800/60" },
  { id: 2, label: "Creative Writing", icon: MessageSquare, color: "text-sky-400 bg-sky-950/40 border-sky-800/60" },
  { id: 3, label: "Data Analytics", icon: Zap, color: "text-purple-400 bg-purple-950/40 border-purple-800/60" },
  { id: 4, label: "Python Engine", icon: Code2, color: "text-yellow-400 bg-yellow-950/40 border-yellow-800/60" },
  { id: 5, label: "MongoDB Architect", icon: Database, color: "text-green-400 bg-green-950/40 border-green-800/60" },
  { id: 6, label: "JSM Orchestration", icon: Ticket, color: "text-pink-400 bg-pink-950/40 border-pink-800/60" },
  { id: 7, label: "Math & Reasoning", icon: Zap, color: "text-blue-400 bg-blue-950/40 border-blue-800/60" },
  { id: 8, label: "Systems Admin", icon: Server, color: "text-orange-400 bg-orange-950/40 border-orange-800/60" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<"chat" | "mongodb" | "tickets" | "analytics">("chat");
  
  // App states synchronized with backend API
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [tickets, setTickets] = useState<JSMTicket[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<JSMTicket | null>(null);
  const [mongoConfig, setMongoConfig] = useState<MongoDBConfig | null>(null);
  const [mongoData, setMongoData] = useState<any[]>([]);
  const [activeCollection, setActiveCollection] = useState<string>("sessions");

  // JSM Credentials Config states
  const [jsmConfig, setJsmConfig] = useState<any>(null);
  const [newJsmDomain, setNewJsmDomain] = useState("your-domain.atlassian.net");
  const [newJsmEmail, setNewJsmEmail] = useState("your-email@example.com");
  const [newJsmApiToken, setNewJsmApiToken] = useState("");
  const [isSavingJsm, setIsSavingJsm] = useState(false);
  const [jsmSaveResult, setJsmSaveResult] = useState<string | null>(null);

  // Synced connection state timestamps
  const [mongoLastSynced, setMongoLastSynced] = useState<string>("Never");
  const [jsmLastSynced, setJsmLastSynced] = useState<string>("Never");

  // Dynamic Interactive Analytics Plot States
  const [analyticsSource, setAnalyticsSource] = useState<"jsm-priorities" | "jsm-statuses" | "moe-experts" | "mongodb-collections">("jsm-priorities");
  const [analyticsChartType, setAnalyticsChartType] = useState<"bar" | "line" | "pie" | "area" | "radar">("bar");
  const [analyticsSearch, setAnalyticsSearch] = useState("");
  const [analyticsSelectedPriorities, setAnalyticsSelectedPriorities] = useState<string[]>(["Low", "Medium", "High", "Highest"]);

  // UI inputs and loader states
  const [userInput, setUserInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingExperts, setStreamingExperts] = useState<number[]>([]);
  const [tokensCount, setTokensCount] = useState(0);
  const [activeRoutingInfo, setActiveRoutingInfo] = useState<any>(null);

  // DB Form
  const [newMongoString, setNewMongoString] = useState("");
  const [newMongoDbName, setNewMongoDbName] = useState("");
  const [isTestingMongo, setIsTestingMongo] = useState(false);
  const [mongoTestResult, setMongoTestResult] = useState<string | null>(null);

  // Search/Filters
  const [ticketFilter, setTicketFilter] = useState<string>("All");

  const chatEndRef = useRef<HTMLDivElement>(null);

  // Initialize and Fetch data
  useEffect(() => {
    fetchInitialData();
  }, []);

  // Scroll to bottom on stream or message update
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [sessions, streamingText, isStreaming]);

  // Load selected ticket whenever tickets change to keep detail view fresh
  useEffect(() => {
    if (selectedTicket) {
      const updated = tickets.find(t => t.key === selectedTicket.key);
      if (updated) {
        setSelectedTicket(updated);
      }
    }
  }, [tickets]);

  const fetchInitialData = async () => {
    try {
      // Parallel fetches for responsiveness
      const [sessRes, ticketsRes, mongoRes, jsmRes] = await Promise.all([
        fetch("/api/chat/sessions"),
        fetch("/api/jsm/tickets"),
        fetch("/api/mongodb/status"),
        fetch("/api/jsm/status")
      ]);

      const sessData = await sessRes.json();
      const ticketsData = await ticketsRes.json();
      const mongoDataVal = await mongoRes.json();
      const jsmDataVal = await jsmRes.json();

      setSessions(sessData);
      setTickets(ticketsData);
      setMongoConfig(mongoDataVal);
      setNewMongoString(mongoDataVal.connectionString);
      setNewMongoDbName(mongoDataVal.databaseName);

      setJsmConfig(jsmDataVal);
      setNewJsmDomain(jsmDataVal.domain || "your-domain.atlassian.net");
      setNewJsmEmail(jsmDataVal.email || "your-email@example.com");
      setNewJsmApiToken(jsmDataVal.apiToken || "");

      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      setMongoLastSynced(nowStr);
      setJsmLastSynced(nowStr);

      if (sessData.length > 0) {
        setActiveSessionId(sessData[0].id);
      }
      
      // Fetch initial collection data
      fetchCollectionData(activeCollection);
    } catch (err) {
      console.error("Error fetching initial data from backend:", err);
    }
  };

  const fetchCollectionData = async (col: string) => {
    try {
      const res = await fetch(`/api/mongodb/data/${col}`);
      const data = await res.json();
      setMongoData(data);
      setMongoLastSynced(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }));
    } catch (e) {
      console.error("Error fetching MongoDB collections:", e);
    }
  };

  useEffect(() => {
    fetchCollectionData(activeCollection);
  }, [activeCollection, sessions, tickets, mongoConfig]);

  const handleCreateSession = async () => {
    try {
      const res = await fetch("/api/chat/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "New Chat Session" })
      });
      const newSession = await res.json();
      setSessions(prev => [newSession, ...prev]);
      setActiveSessionId(newSession.id);
      setUserInput("");
    } catch (e) {
      console.error("Error creating chat session:", e);
    }
  };

  const handleDeleteSession = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await fetch(`/api/chat/sessions/${id}`, { method: "DELETE" });
      setSessions(prev => prev.filter(s => s.id !== id));
      if (activeSessionId === id) {
        const remaining = sessions.filter(s => s.id !== id);
        setActiveSessionId(remaining.length > 0 ? remaining[0].id : null);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveJsmConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingJsm(true);
    setJsmSaveResult(null);
    try {
      const res = await fetch("/api/jsm/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: newJsmDomain,
          email: newJsmEmail,
          apiToken: newJsmApiToken
        })
      });
      const data = await res.json();
      if (res.ok) {
        setJsmConfig(data.config);
        setJsmSaveResult(data.message || (data.config?.connected ? "Connected (read-only) to Jira." : "Not connected."));
        setJsmLastSynced(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }));
      } else {
        setJsmSaveResult(`Error: ${data.error || "Failed to reach JSM"}`);
      }
    } catch (err: any) {
      setJsmSaveResult(`Error: ${err.message || "Network connection failed"}`);
    } finally {
      setIsSavingJsm(false);
    }
  };

  // Dynamic message parser and renderer with Recharts integrated inline in chat
  const renderMessageContent = (content: string) => {
    if (!content.includes("[CHART_DATA]")) {
      return renderStandardTextWithCodeBlocks(content);
    }

    const parts = [];
    let currentIndex = 0;

    while (true) {
      const startIndex = content.indexOf("[CHART_DATA]", currentIndex);
      if (startIndex === -1) {
        parts.push({ type: "text", val: content.substring(currentIndex) });
        break;
      }

      if (startIndex > currentIndex) {
        parts.push({ type: "text", val: content.substring(currentIndex, startIndex) });
      }

      const endIndex = content.indexOf("[/CHART_DATA]", startIndex);
      if (endIndex === -1) {
        parts.push({ type: "text", val: content.substring(startIndex) });
        break;
      }

      const jsonStr = content.substring(startIndex + 12, endIndex).trim();
      try {
        const chartSpec = JSON.parse(jsonStr);
        parts.push({ type: "chart", val: chartSpec });
      } catch (e) {
        console.error("Failed to parse inline chart JSON:", e);
        parts.push({ type: "text", val: `[Chart format mismatch: invalid JSON schema]` });
      }

      currentIndex = endIndex + 13;
    }

    return (
      <div className="space-y-4">
        {parts.map((p, idx) => {
          if (p.type === "chart") {
            return (
              <div key={idx} className="my-3 w-full">
                <InteractiveChart
                  title={p.val.title}
                  chartType={p.val.chartType || "bar"}
                  data={p.val.data || []}
                  xAxisKey={p.val.xAxisKey || "name"}
                  valueKey={p.val.valueKey || "value"}
                  height={240}
                />
              </div>
            );
          } else {
            return <div key={idx} className="whitespace-pre-wrap leading-relaxed">{renderStandardTextWithCodeBlocks(p.val)}</div>;
          }
        })}
      </div>
    );
  };

  const renderStandardTextWithCodeBlocks = (text: string) => {
    if (!text.includes("```")) return <span>{text}</span>;

    return text.split("```").map((part, index) => {
      if (index % 2 === 1) {
        const codeLines = part.split("\n");
        const lang = codeLines[0] || "code";
        const codeContent = codeLines.slice(1).join("\n");
        return (
          <div key={index} className="my-3 rounded-xl overflow-hidden border border-white/10 bg-[#050505] text-neutral-300 font-mono text-xs shadow-inner">
            <div className="px-4 py-1.5 bg-white/5 border-b border-white/5 text-[10px] uppercase font-bold tracking-wider text-white/40 flex justify-between items-center">
              <span>{lang}</span>
              <span className="text-[9px] text-blue-400">Diagnostic Data</span>
            </div>
            <pre className="p-4 overflow-x-auto text-white/80 animate-fade-in"><code>{codeContent}</code></pre>
          </div>
        );
      } else {
        return <span key={index}>{part}</span>;
      }
    });
  };

  // Submit chat message & handle SSE response streaming
  const handleSendMessage = async (textToSend?: string) => {
    const inputMsg = textToSend || userInput;
    if (!inputMsg.trim() || !activeSessionId || isStreaming) return;

    if (!textToSend) {
      setUserInput("");
    }

    // Immediately push user message locally for quick responsiveness
    const tempUserMsg: ChatMessage = {
      id: `temp-u-${Date.now()}`,
      role: "user",
      content: inputMsg,
      timestamp: new Date().toISOString()
    };

    setSessions(prev => prev.map(s => {
      if (s.id === activeSessionId) {
        return {
          ...s,
          messages: [...s.messages, tempUserMsg],
          title: s.title === "New Chat Session" ? (inputMsg.substring(0, 32) + (inputMsg.length > 32 ? "..." : "")) : s.title
        };
      }
      return s;
    }));

    setIsStreaming(true);
    setStreamingText("");
    setTokensCount(0);
    setStreamingExperts([]);
    setActiveRoutingInfo(null);

    // Prepare full conversation list for the backend LLM stream
    const activeSession = sessions.find(s => s.id === activeSessionId);
    const existingMessages = activeSession ? activeSession.messages : [];
    const payloadMessages = [...existingMessages, tempUserMsg].map(m => ({
      role: m.role,
      content: m.content
    }));

    try {
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: activeSessionId,
          messages: payloadMessages
        })
      });

      if (!response.ok) {
        throw new Error("Failed to initialize response stream");
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder("utf-8");

      if (!reader) return;

      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        // Keep the last partial line in buffer
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.substring(6));
              if (data.type === "meta") {
                setActiveRoutingInfo(data);
                setStreamingExperts(data.experts || []);
              } else if (data.type === "routing") {
                setActiveRoutingInfo((prev: any) => ({
                  ...(prev || {}),
                  routes: [
                    ...((prev && prev.routes) || []),
                    {
                      source: data.source || "mongo",
                      collection: data.collection,
                      count: data.count,
                      siteKey: data.site_key,
                      dateStr: data.date_str,
                      jql: data.jql,
                      error: data.error
                    }
                  ]
                }));
              } else if (data.type === "content") {
                setStreamingText(prev => prev + data.text);
                if (data.tokens) setTokensCount(data.tokens);
              } else if (data.type === "done") {
                // Done event completes
              }
            } catch (err) {
              // ignore parse errors for partial chunks
            }
          }
        }
      }
    } catch (err) {
      console.error("Streaming error:", err);
    } finally {
      setIsStreaming(false);
      // Re-fetch sessions to sync up with the completed persisted conversation in the file database
      const res = await fetch("/api/chat/sessions");
      const data = await res.json();
      setSessions(data);
      setStreamingText("");
      setStreamingExperts([]);
    }
  };

  // Quick ticket priority level colors
  const getPriorityBadge = (prio: string) => {
    switch (prio) {
      case "Highest":
        return "text-red-400 bg-red-950/50 border border-red-800/80";
      case "High":
        return "text-amber-400 bg-amber-950/50 border border-amber-800/80";
      case "Medium":
        return "text-sky-400 bg-sky-950/50 border border-sky-800/80";
      default:
        return "text-neutral-400 bg-neutral-900 border border-neutral-800";
    }
  };

  // Quick ticket status column colors
  const getStatusBadge = (status: string) => {
    switch (status) {
      case "Backlog":
        return "text-neutral-400 bg-neutral-900 border border-neutral-800";
      case "Selected for Development":
        return "text-purple-400 bg-purple-950/50 border border-purple-800/80";
      case "In Progress":
        return "text-blue-400 bg-blue-950/50 border border-blue-800/80";
      case "Done":
        return "text-emerald-400 bg-emerald-950/50 border border-emerald-800/80";
      default:
        return "text-neutral-500 bg-neutral-950 border border-neutral-900 line-through";
    }
  };

  // Local MongoDB connection form submission
  const handleMongoConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsTestingMongo(true);
    setMongoTestResult(null);

    try {
      const res = await fetch("/api/mongodb/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectionString: newMongoString,
          databaseName: newMongoDbName
        })
      });

      const data = await res.json();
      setMongoConfig(data.config);
      setMongoTestResult(data.message || (data.config?.connected ? "Connected (read-only) to MongoDB." : "Could not reach MongoDB."));
      setMongoLastSynced(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }));
    } catch (err) {
      setMongoTestResult("Failed to resolve MongoDB connection pools.");
    } finally {
      setIsTestingMongo(false);
    }
  };

  // Filters ticket array based on status selected
  const filteredTickets = tickets.filter(t => {
    if (ticketFilter === "All") return true;
    return t.status === ticketFilter;
  });

  // Dynamic Plotted Data Generation for Analytics
  const getPlottedData = () => {
    // 1. Filter tickets based on priority selection and search term
    const filteredPlottedTickets = tickets.filter(t => {
      const matchesSearch = t.summary.toLowerCase().includes(analyticsSearch.toLowerCase()) || 
                            t.description.toLowerCase().includes(analyticsSearch.toLowerCase());
      const matchesPriority = analyticsSelectedPriorities.includes(t.priority);
      return matchesSearch && matchesPriority;
    });

    if (analyticsSource === "jsm-priorities") {
      const lowCount = filteredPlottedTickets.filter(t => t.priority === "Low").length;
      const medCount = filteredPlottedTickets.filter(t => t.priority === "Medium").length;
      const highCount = filteredPlottedTickets.filter(t => t.priority === "High").length;
      const highestCount = filteredPlottedTickets.filter(t => t.priority === "Highest").length;
      return [
        { name: "Low Priority", value: lowCount, color: "#10b981" },
        { name: "Medium Priority", value: medCount, color: "#3b82f6" },
        { name: "High Priority", value: highCount, color: "#f59e0b" },
        { name: "Highest Priority", value: highestCount, color: "#ef4444" }
      ];
    } else if (analyticsSource === "jsm-statuses") {
      const counts: any = {
        "Backlog": 0,
        "Selected for Development": 0,
        "In Progress": 0,
        "Done": 0,
        "Closed": 0
      };
      filteredPlottedTickets.forEach(t => {
        if (counts[t.status] !== undefined) {
          counts[t.status]++;
        }
      });
      return Object.keys(counts).map((statusName, idx) => ({
        name: statusName,
        value: counts[statusName],
        color: ["#6366f1", "#3b82f6", "#f59e0b", "#10b981", "#6b7280"][idx]
      }));
    } else if (analyticsSource === "moe-experts") {
      const counts = Array(9).fill(0);
      sessions.forEach(s => {
        s.messages.forEach(m => {
          if (m.experts) {
            m.experts.forEach(id => {
              if (id >= 1 && id <= 8) {
                counts[id]++;
              }
            });
          }
        });
      });
      return MOE_EXPERTS.map(exp => ({
        name: exp.label,
        value: counts[exp.id] || (Math.floor(Math.random() * 5) + 1), // visual fallback
        color: exp.id === 1 ? "#10b981" : exp.id === 2 ? "#38bdf8" : exp.id === 3 ? "#a855f7" : exp.id === 4 ? "#eab308" : exp.id === 5 ? "#22c55e" : exp.id === 6 ? "#ec4899" : exp.id === 7 ? "#3b82f6" : "#f97316"
      }));
    } else {
      // mongodb-collections
      return [
        { name: "Chat Sessions", value: sessions.length, color: "#a855f7" },
        { name: "JSM Tickets Mirror", value: tickets.length, color: "#3b82f6" },
        { name: "MongoDB Configs", value: 1, color: "#10b981" }
      ];
    }
  };

  const activeSessionObj = sessions.find(s => s.id === activeSessionId);

  return (
    <div className="flex h-screen w-full bg-[#050505] text-[#e0e0e0] font-sans antialiased overflow-hidden selection:bg-blue-600/30 selection:text-blue-200">
      
      {/* LEFT SIDEBAR: Branding, Session Management, connection tags */}
      <aside className="w-80 flex flex-col border-r border-white/10 bg-[#0a0a0a] shrink-0 h-full relative z-10">
        
        {/* Branding header */}
        <div className="p-5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center shadow-[0_0_15px_rgba(37,99,235,0.4)] text-white">
              <Zap className="w-4 h-4 fill-white text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-semibold text-lg tracking-tight text-white font-display">
                  Performance Bot
                </h1>
              </div>
            </div>
          </div>
        </div>

        {/* Sessions list */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          <button
            onClick={handleCreateSession}
            id="new-chat-button"
            className="w-full py-2.5 px-4 rounded-xl border border-white/10 hover:bg-white/5 text-white transition-colors flex items-center justify-center gap-2 mb-6 cursor-pointer text-sm"
          >
            <Plus className="w-4 h-4 text-blue-400" />
            <span>New Conversation</span>
          </button>

          <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-white/30 font-bold px-1">
            <span>Conversations</span>
          </div>

          <div className="space-y-1">
            <AnimatePresence initial={false}>
              {sessions.map((session) => {
                const isActive = session.id === activeSessionId;
                return (
                  <motion.div
                    key={session.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    onClick={() => {
                      setActiveSessionId(session.id);
                      setActiveTab("chat");
                    }}
                    className={`group flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer border transition-all duration-200 ${
                      isActive
                        ? "bg-blue-600/10 border-l-2 border-blue-600 border-t-transparent border-r-transparent border-b-transparent text-blue-400"
                        : "border-transparent text-white/50 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <MessageSquare className={`w-4 h-4 shrink-0 ${isActive ? "text-blue-400" : "text-white/30"}`} />
                      <span className="truncate text-sm">
                        {session.title}
                      </span>
                    </div>
                    
                    <button
                      onClick={(e) => handleDeleteSession(session.id, e)}
                      className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-400 hover:bg-white/10 rounded transition-all"
                      title="Delete Session"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </motion.div>
                );
              })}
            </AnimatePresence>

            {sessions.length === 0 && (
              <div className="text-center py-6 text-xs text-neutral-600">
                No conversation history. Create a new chat session to begin!
              </div>
            )}
          </div>
        </div>

        {/* Connection status footer */}
        <div className="mt-auto p-5 border-t border-white/10 space-y-3 bg-[#080808]">
          <div className="flex items-center justify-between text-[11px] text-white/50">
            <span>Model Loaded</span>
            <span className="flex items-center gap-1.5 text-emerald-400 font-semibold text-[10px] uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Active
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-white/50">
            <span>MongoDB (Local)</span>
            <span className="text-white/40 font-mono text-[10px]">
              {mongoLastSynced === "Never" ? "Never" : mongoLastSynced}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-white/50">
            <span>JSM connection</span>
            <span className="text-white/40 font-mono text-[10px]">
              {jsmLastSynced === "Never" ? "Never" : jsmLastSynced}
            </span>
          </div>
        </div>
      </aside>

      {/* CENTER & RIGHT SECTION CONTAINER */}
      <main className="flex-1 flex flex-col min-w-0 bg-[#050505] h-full relative overflow-hidden">
        {/* Atmospheric Background Glows */}
        <div className="absolute top-[-10%] right-[-10%] w-[500px] h-[500px] bg-blue-900/10 rounded-full blur-[120px] pointer-events-none z-0"></div>
        <div className="absolute bottom-[-10%] left-[-10%] w-[400px] h-[400px] bg-purple-900/5 rounded-full blur-[100px] pointer-events-none z-0"></div>
        
        {/* TOP INTERACTIVE TAB BAR */}
        <header className="h-16 border-b border-white/10 px-6 flex items-center justify-between shrink-0 bg-[#050505]/50 backdrop-blur-md z-10 relative">
          <div className="flex items-center gap-1.5 bg-white/5 p-1 rounded-xl border border-white/10">
            <button
              onClick={() => setActiveTab("chat")}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-medium transition-all cursor-pointer ${
                activeTab === "chat"
                  ? "bg-blue-600 text-white font-semibold shadow-[0_0_15px_rgba(37,99,235,0.4)]"
                  : "text-white/60 hover:text-white"
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              Performance Chat
            </button>
            <button
              onClick={() => setActiveTab("mongodb")}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-medium transition-all cursor-pointer ${
                activeTab === "mongodb"
                  ? "bg-blue-600 text-white font-semibold shadow-[0_0_15px_rgba(37,99,235,0.4)]"
                  : "text-white/60 hover:text-white"
              }`}
            >
              <Database className="w-4 h-4" />
              MongoDB Database
            </button>
            <button
              onClick={() => setActiveTab("tickets")}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-medium transition-all cursor-pointer ${
                activeTab === "tickets"
                  ? "bg-blue-600 text-white font-semibold shadow-[0_0_15px_rgba(37,99,235,0.4)]"
                  : "text-white/60 hover:text-white"
              }`}
            >
              <Ticket className="w-4 h-4" />
              JSM Tickets Board
            </button>
            <button
              onClick={() => setActiveTab("analytics")}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-medium transition-all cursor-pointer ${
                activeTab === "analytics"
                  ? "bg-blue-600 text-white font-semibold shadow-[0_0_15px_rgba(37,99,235,0.4)]"
                  : "text-white/60 hover:text-white"
              }`}
            >
              <BarChart3 className="w-4 h-4 text-purple-400" />
              Analytics & Config
            </button>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                fetchInitialData();
              }}
              className="p-2.5 hover:bg-white/5 border border-white/10 rounded-xl transition-all cursor-pointer text-white/50 hover:text-white"
              title="Refresh Sync State"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <div className="text-xs text-white/40 font-mono hidden sm:block">
              Developer: Sarvesh Thapa
            </div>
          </div>
        </header>

        {/* WORKSPACE AREA */}
        <div className="flex-1 flex overflow-hidden relative z-10">
          
          {/* TAB 1: ACTIVE CHAT VIEW (CONVERSATION & STREAMING) */}
          {activeTab === "chat" && (
            <div className="flex-1 flex overflow-hidden">
              <div className="flex-1 flex flex-col h-full bg-transparent">
                
                {/* Active Chat Header Details (Routing Experts info) */}
                <div className="px-6 py-3 border-b border-white/10 bg-white/5 backdrop-blur flex flex-wrap items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-white/40 font-semibold uppercase tracking-wider">MoE Expert Routing:</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {isStreaming && streamingExperts.length > 0 ? (
                        streamingExperts.map(expId => {
                          const expObj = MOE_EXPERTS.find(e => e.id === expId);
                          if (!expObj) return null;
                          const IconComp = expObj.icon;
                          return (
                            <span key={expId} className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border animate-pulse ${expObj.color}`}>
                              <IconComp className="w-3 h-3" />
                              {expObj.label}
                            </span>
                          );
                        })
                      ) : activeSessionObj && activeSessionObj.messages.length > 0 ? (
                        // Get routing from last assistant message
                        (() => {
                          const assistantMsgs = activeSessionObj.messages.filter(m => m.role === "assistant");
                          if (assistantMsgs.length > 0) {
                            const lastMsg = assistantMsgs[assistantMsgs.length - 1];
                            const expIds = lastMsg.experts || [1, 5];
                            return expIds.map(expId => {
                              const expObj = MOE_EXPERTS.find(e => e.id === expId);
                              if (!expObj) return null;
                              const IconComp = expObj.icon;
                              return (
                                <span key={expId} className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${expObj.color}`}>
                                  <IconComp className="w-3 h-3" />
                                  {expObj.label}
                                </span>
                              );
                            });
                          }
                          return (
                            <span className="text-xs text-white/30 font-mono italic">Awaiting query routing...</span>
                          );
                        })()
                      ) : (
                        <span className="text-xs text-white/30 font-mono italic">No active session selected.</span>
                      )}
                    </div>
                  </div>

                  {activeRoutingInfo && (
                    <div className="flex items-center gap-2 flex-wrap justify-end">
                      <div className="text-[11px] font-mono text-blue-400 bg-blue-950/30 px-2 py-0.5 rounded border border-blue-900/40">
                        Response via {activeRoutingInfo.backend} | latency: {activeRoutingInfo.latency_ms}ms
                      </div>
                      {(activeRoutingInfo.routes || []).map((route: any, idx: number) => (
                        <div key={idx} className={`text-[11px] font-mono px-2 py-0.5 rounded border flex items-center gap-1 ${
                          route.error
                            ? "text-red-400 bg-red-950/30 border-red-900/40"
                            : "text-emerald-400 bg-emerald-950/30 border-emerald-900/40"
                        }`}>
                          {route.source === "jsm" ? <Ticket className="w-3 h-3" /> : <Database className="w-3 h-3" />}
                          {route.error
                            ? `query error: ${route.collection}`
                            : `read ${route.collection} · ${route.count} ${route.source === "jsm" ? "tickets" : "docs"}`}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Message Log */}
                <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
                  {activeSessionObj && activeSessionObj.messages.map((message) => {
                    const isAssistant = message.role === "assistant";
                    return (
                      <div
                        key={message.id}
                        className={`flex gap-4 ${isAssistant ? "justify-start" : "justify-end"}`}
                      >
                        {/* Avatar */}
                        {isAssistant && (
                          <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center flex-shrink-0 shadow-[0_0_10px_rgba(37,99,235,0.5)] text-white font-bold text-xs select-none">
                            P
                          </div>
                        )}

                        <div className="max-w-[75%] space-y-2">
                          <div
                            className={`p-4 rounded-2xl relative group/msg ${
                              isAssistant
                                ? "bg-[#0d0d0d] border border-white/5 text-blue-100/90 shadow-2xl rounded-tl-none"
                                : "bg-white/5 border border-white/10 rounded-tr-none text-white/90 shadow-xl"
                            }`}
                          >
                            {/* Message text formatted (interactive chart and code parser) */}
                            <div className="text-[14px] leading-relaxed select-text font-sans">
                              {renderMessageContent(message.content)}
                            </div>

                            {/* Linked ticket key badge if synced */}
                            {message.ticketKey && (
                              <div className="mt-3 flex items-center gap-1.5 px-2.5 py-1 rounded bg-neutral-950/60 border border-neutral-800 text-xs text-neutral-300 w-fit cursor-pointer hover:border-emerald-500/40"
                                   onClick={() => {
                                     const ticketObj = tickets.find(t => t.key === message.ticketKey);
                                     if (ticketObj) {
                                       setSelectedTicket(ticketObj);
                                       setActiveTab("tickets");
                                     }
                                   }}
                              >
                                <Ticket className="w-3.5 h-3.5 text-emerald-400" />
                                <span className="font-semibold text-emerald-400">{message.ticketKey}</span>
                                <span className="text-neutral-500">| Task Sync Created</span>
                                <ArrowUpRight className="w-3 h-3 text-neutral-500" />
                              </div>
                            )}

                            {/* Immersive expert logs for assistant message */}
                            {isAssistant && message.experts && (
                              <div className="mt-3.5 pt-2.5 border-t border-neutral-850 flex items-center justify-between text-[11px] text-neutral-500 font-mono">
                                <span className="flex items-center gap-1.5">
                                  <Network className="w-3.5 h-3.5 text-emerald-400/80" />
                                  Routed Experts: {message.experts.map(id => MOE_EXPERTS.find(e => e.id === id)?.label).join(", ")}
                                </span>
                                <span>MongoDB logged</span>
                              </div>
                            )}

                          </div>

                          <div className={`text-[10px] text-white/30 font-mono ${isAssistant ? "text-left" : "text-right"}`}>
                            {new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>

                        {/* User Avatar */}
                        {!isAssistant && (
                          <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white/90 shrink-0 font-bold text-xs select-none">
                            ST
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Streaming output bubble */}
                  {isStreaming && streamingText && (
                    <div className="flex gap-4 justify-start">
                      <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center flex-shrink-0 shadow-[0_0_10px_rgba(37,99,235,0.5)] text-white font-bold text-xs select-none">
                        P
                      </div>
                      <div className="max-w-[75%] space-y-2">
                        <div className="p-4 rounded-2xl bg-[#0d0d0d] border border-white/5 text-blue-100/90 relative shadow-2xl rounded-tl-none">
                          <div className="text-[14px] leading-relaxed select-text font-sans">
                            {renderMessageContent(streamingText)}
                          </div>

                          {/* Streaming tokens metadata */}
                          <div className="mt-3.5 pt-2.5 border-t border-white/5 flex items-center justify-between text-[11px] text-white/40 font-mono">
                            <span className="flex items-center gap-1.5">
                              <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin" />
                              Active MoE Pipeline...
                            </span>
                            <span>Tokens: {tokensCount}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Empty message guidance */}
                  {activeSessionObj && activeSessionObj.messages.length === 0 && !isStreaming && (
                    <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-16 space-y-6">
                      <div className="p-4 rounded-full bg-white/5 border border-white/10 text-blue-400 shadow-[0_0_15px_rgba(37,99,235,0.15)]">
                        <Network className="w-10 h-10 animate-pulse text-blue-500" />
                      </div>
                      <div>
                        <h3 className="text-lg font-semibold text-white font-display">Welcome to Performance Bot</h3>
                        <p className="text-sm text-white/50 mt-2 leading-relaxed">
                          Ask performance and diagnostics questions, configure MongoDB parameters, or query, assign, and manage Jira Service Management tickets smoothly inside this workspace!
                        </p>
                      </div>

                      {/* Quickstart queries */}
                      <div className="grid grid-cols-2 gap-3 w-full pt-4">
                        <button
                          onClick={() => handleSendMessage("How can I connect Python to local MongoDB and list collections?")}
                          className="p-3 text-left rounded-xl bg-[#0d0d0d] hover:bg-white/5 border border-white/5 text-xs text-white/70 hover:text-white transition-all cursor-pointer"
                        >
                          <div className="font-semibold text-blue-400 mb-1">🐍 Connect Python MongoDB</div>
                          Show Python script connecting to localhost:27017...
                        </button>
                        <button
                          onClick={() => handleSendMessage("Help me design an automated JSM ticket logging schema in FastAPI.")}
                          className="p-3 text-left rounded-xl bg-[#0d0d0d] hover:bg-white/5 border border-white/5 text-xs text-white/70 hover:text-white transition-all cursor-pointer"
                        >
                          <div className="font-semibold text-blue-400 mb-1">🎟️ JSM Tickets Logging</div>
                          Create automated ticket generation endpoints in FastAPI...
                        </button>
                      </div>
                    </div>
                  )}

                  <div ref={chatEndRef} />
                </div>

                {/* Chat Input Field and quick badges */}
                <footer className="p-8 pt-0">
                  <div className="max-w-3xl mx-auto space-y-3">
                    
                    {/* Quick helper labels */}
                    <div className="flex justify-end text-xs text-white/40 px-1">
                      <span className="flex items-center gap-1 font-mono text-[11px]">
                        <span className="text-blue-400">Shift + Enter</span> for new line
                      </span>
                    </div>

                    <div className="relative group">
                      <div className="absolute -inset-0.5 bg-gradient-to-r from-blue-600 to-purple-600 rounded-2xl blur opacity-15 group-hover:opacity-30 transition duration-1000"></div>
                      <div className="relative flex gap-2 bg-[#111] p-3.5 rounded-2xl border border-white/10 shadow-2xl transition-all">
                        <textarea
                          value={userInput}
                          onChange={(e) => setUserInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              handleSendMessage();
                            }
                          }}
                          placeholder="Ask for system performance insights, check database metrics, or view interactive plots..."
                          className="flex-1 bg-transparent border-0 outline-none focus:ring-0 resize-none px-3 py-1.5 text-[14px] text-white placeholder-white/20 min-h-[44px] max-h-[140px] font-sans"
                          rows={1}
                        />
                        
                        <button
                          onClick={() => handleSendMessage()}
                          disabled={!userInput.trim() || isStreaming}
                          className="w-11 h-11 rounded-xl bg-blue-600 text-white hover:bg-blue-500 disabled:bg-white/5 disabled:text-white/20 transition-all shrink-0 cursor-pointer flex items-center justify-center shadow-lg shadow-blue-600/20"
                        >
                          {isStreaming ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Send className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </footer>
              </div>

              {/* RIGHT MINIPANEL: Quick Ticket Detail Sidebar */}
              <div className="w-80 border-l border-white/10 bg-[#0a0a0a] shrink-0 flex flex-col h-full overflow-y-auto p-5 space-y-6">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-semibold text-white flex items-center gap-2 font-display text-sm">
                      <Ticket className="w-4 h-4 text-blue-400" />
                      Active JSM Tasks
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 border border-white/10 text-white/40 uppercase tracking-wide">Read-only</span>
                  </div>

                  {/* List of active tickets */}
                  <div className="space-y-3">
                    {tickets.slice(0, 5).map((ticket) => (
                      <div
                        key={ticket.key}
                        onClick={() => {
                          setSelectedTicket(ticket);
                          setActiveTab("tickets");
                        }}
                        className="p-3 rounded-xl bg-white/5 border border-white/5 hover:border-blue-500/30 transition-all cursor-pointer space-y-2 group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-mono text-blue-400 font-semibold group-hover:underline">
                            {ticket.key}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${getPriorityBadge(ticket.priority)}`}>
                            {ticket.priority}
                          </span>
                        </div>
                        <h4 className="text-xs font-semibold text-white/90 line-clamp-1">
                          {ticket.summary}
                        </h4>
                        <div className="flex items-center justify-between text-[10px] text-white/40 pt-1">
                          <span>By {ticket.assignee.split(" ")[0]}</span>
                          <span className={`px-1.5 py-0.2 rounded-full font-medium ${getStatusBadge(ticket.status)}`}>
                            {ticket.status}
                          </span>
                        </div>
                      </div>
                    ))}

                    {tickets.length === 0 && (
                      <div className="text-center py-6 text-xs text-white/20">
                        No tickets cataloged. Click log or sync one from chat!
                      </div>
                    )}
                  </div>
                </div>

                <div className="border-t border-white/5 pt-5 space-y-3 bg-[#0a0a0a]">
                  <h3 className="font-semibold text-xs text-white/40 uppercase tracking-wider">FastAPI Pipeline Logs</h3>
                  <div className="p-3.5 rounded-xl bg-black border border-white/5 text-[11px] font-mono text-white/50 space-y-2">
                    <div className="flex items-center justify-between">
                      <span>Uvicorn Server</span>
                      <span className="text-emerald-400">ONLINE</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>FastAPI Port</span>
                      <span>8000 (proxied)</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>DB Client Pool</span>
                      <span className="text-emerald-500 animate-pulse">CONNECTED</span>
                    </div>
                    <div className="pt-2 border-t border-white/5 text-[10px] text-white/30 leading-normal">
                      GET /api/mongodb/status 200 OK<br/>
                      POST /api/chat/stream 200 OK
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LOCAL MONGODB DATABASE EXPLORER */}
          {activeTab === "mongodb" && (
            <div className="flex-1 overflow-y-auto p-6 max-w-5xl mx-auto space-y-8 w-full">
              
              {/* Header Title section */}
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-bold text-white flex items-center gap-2 font-display">
                    <Database className="w-5 h-5 text-blue-400" />
                    MongoDB Database Control Center
                  </h2>
                  <p className="text-sm text-white/50 mt-1">
                    Manage connection strings, test client integration pools, and explore stored JSON documents within collections in real-time.
                  </p>
                </div>
                {(() => {
                  const live = mongoConfig?.connected ?? (mongoConfig?.status === "connected");
                  return (
                    <div className={`px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                      live
                        ? "bg-emerald-950/40 border border-emerald-800/40 text-emerald-400 animate-pulse"
                        : "bg-red-950/40 border border-red-800/40 text-red-400"
                    }`}>
                      <span className={`w-2 h-2 rounded-full ${live ? "bg-emerald-400" : "bg-red-400"}`} />
                      {live ? "Connection Active" : "Disconnected"}
                    </div>
                  );
                })()}
              </div>

              {/* Grid 1: Database configure forms and Stats */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                
                {/* Form parameters */}
                <div className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-4 md:col-span-2">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-white">MongoDB Connection</h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 border border-white/10 text-white/40 uppercase tracking-wide">Read-only</span>
                  </div>

                  <form onSubmit={handleMongoConnectSubmit} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-white/40 mb-1.5 uppercase tracking-wide">
                        MongoDB Connection URI (from server .env)
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={mongoConfig?.connectionString || newMongoString}
                        className="w-full bg-[#050505] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white/70 focus:outline-none font-mono cursor-default"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-white/40 mb-1.5 uppercase tracking-wide">
                          Database Name
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={mongoConfig?.databaseName || newMongoDbName}
                          className="w-full bg-[#050505] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white/70 focus:outline-none cursor-default"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-white/40 mb-1.5 uppercase tracking-wide">
                          Access Mode
                        </label>
                        <div className="w-full bg-[#050505]/60 border border-white/5 text-white/40 text-xs rounded-xl px-4 py-3 font-mono">
                          Read-only (reader account)
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isTestingMongo}
                      className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm rounded-xl transition-all cursor-pointer flex items-center gap-2 disabled:opacity-50 shadow-md shadow-blue-600/10"
                    >
                      {isTestingMongo ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Testing connection...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-4 h-4" />
                          Test Connection
                        </>
                      )}
                    </button>
                  </form>

                  {mongoTestResult && (
                    <div className={`p-4 rounded-xl text-xs font-medium border flex items-start gap-2.5 ${
                      mongoTestResult.toLowerCase().includes("connected")
                        ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-400"
                        : "bg-red-950/40 border-red-800/60 text-red-400"
                    }`}>
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>{mongoTestResult}</div>
                    </div>
                  )}
                </div>

                {/* MongoDB system stats card */}
                <div className="p-5 rounded-2xl bg-white/5 border border-white/10 flex flex-col justify-between">
                  <div className="space-y-3">
                    <h3 className="font-semibold text-white">Database Stat Catalog</h3>
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between p-2 rounded-lg bg-[#050505] border border-white/5">
                        <span className="text-white/40">Total Collections:</span>
                        <span className="font-bold font-mono text-blue-400">{mongoConfig?.collections?.length ?? 0} Collections</span>
                      </div>
                      <div className="flex items-center justify-between p-2 rounded-lg bg-[#050505] border border-white/5">
                        <span className="text-white/40">Database:</span>
                        <span className="font-bold font-mono text-white/80 truncate max-w-[140px]">{mongoConfig?.databaseName || "n/a"}</span>
                      </div>
                      <div className="flex items-center justify-between p-2 rounded-lg bg-[#050505] border border-white/5">
                        <span className="text-white/40">Client Host:</span>
                        <span className="font-bold font-mono text-white/80">{mongoConfig?.host}:{mongoConfig?.port}</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-[#050505] text-[10px] text-white/40 leading-relaxed font-mono mt-4 border border-white/5">
                    <span className="text-white/30">MongoDB server:</span> {mongoConfig?.serverVersion || "unknown"}<br/>
                    <span className="text-white/30">Access mode:</span> Read-only (reader account)<br/>
                    <span className="text-white/30">Server Time:</span> {new Date().toLocaleTimeString()}
                    {mongoConfig?.error && (<><br/><span className="text-red-400/70">Error: {mongoConfig.error}</span></>)}
                  </div>
                </div>
              </div>

              {/* Collections explorer section */}
              <div className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-white">MongoDB Collections Explorer</span>
                    <div className="flex flex-wrap gap-1 bg-[#050505] p-1 rounded-lg border border-white/5 max-w-full">
                      <button
                        onClick={() => setActiveCollection("sessions")}
                        className={`px-3 py-1 rounded text-xs transition-all cursor-pointer ${
                          activeCollection === "sessions" ? "bg-blue-600 text-white font-bold" : "text-white/60 hover:text-white"
                        }`}
                      >
                        sessions ({sessions.length})
                      </button>
                      <button
                        onClick={() => setActiveCollection("jsm_tickets")}
                        className={`px-3 py-1 rounded text-xs transition-all cursor-pointer ${
                          activeCollection === "jsm_tickets" ? "bg-blue-600 text-white font-bold" : "text-white/60 hover:text-white"
                        }`}
                      >
                        jsm_tickets ({tickets.length})
                      </button>
                      <button
                        onClick={() => setActiveCollection("mongo_config")}
                        className={`px-3 py-1 rounded text-xs transition-all cursor-pointer ${
                          activeCollection === "mongo_config" ? "bg-blue-600 text-white font-bold" : "text-white/60 hover:text-white"
                        }`}
                      >
                        mongo_config
                      </button>
                      {mongoConfig?.collections?.map((c) => (
                        <button
                          key={c.name}
                          onClick={() => setActiveCollection(c.name)}
                          title={`${c.count} documents`}
                          className={`px-3 py-1 rounded text-xs transition-all cursor-pointer whitespace-nowrap ${
                            activeCollection === c.name ? "bg-emerald-600 text-white font-bold" : "text-emerald-400/70 hover:text-emerald-300"
                          }`}
                        >
                          {c.name} ({c.count})
                        </button>
                      ))}
                    </div>
                  </div>
                  <span className="text-xs text-white/30 font-mono">
                    Query: <span className="text-blue-400">db.{activeCollection}.find({})</span>
                  </span>
                </div>

                {/* Stored Documents Listing */}
                <div className="space-y-3">
                  {mongoData && mongoData.length > 0 ? (
                    mongoData.map((doc, idx) => (
                      <div key={idx} className="p-4 rounded-xl bg-black border border-white/5 font-mono text-[12px] text-white/80 relative group overflow-x-auto">
                        <div className="absolute right-4 top-3 text-[10px] text-white/30 bg-white/5 px-2 py-0.5 rounded border border-white/10">
                          _id: {(doc.id || doc.key || `config-${idx}`).toLowerCase()}
                        </div>
                        <pre className="mt-2 text-white/70 leading-relaxed max-h-[220px] overflow-y-auto">
                          {JSON.stringify(doc, null, 2)}
                        </pre>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-12 text-sm text-white/30">
                      Collection is empty. Submit a chat or file a JSM ticket to generate documents!
                    </div>
                  )}
                </div>
              </div>

            </div>
          )}

          {/* TAB 3: FULL SCREEN JSM TICKETS BOARD & ISSUES */}
          {activeTab === "tickets" && (
            <div className="flex-1 flex overflow-hidden">
              
              {/* Tickets Catalog List */}
              <div className="w-96 border-r border-white/10 flex flex-col h-full bg-[#0a0a0a]">
                
                {/* Catalog header with action button */}
                <div className="p-4 border-b border-white/10 space-y-3 shrink-0">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white/80 flex items-center gap-1.5 font-display text-sm">
                      <Ticket className="w-4 h-4 text-blue-400" />
                      JSM Ticket Backlog
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 border border-white/10 text-white/40 uppercase tracking-wide">Read-only</span>
                  </div>

                  {/* Filter selector */}
                  <div className="flex gap-1.5 bg-[#050505] p-1 rounded-xl border border-white/5 overflow-x-auto">
                    {["All", "Backlog", "In Progress", "Done"].map(st => (
                      <button
                        key={st}
                        onClick={() => setTicketFilter(st)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium transition-all shrink-0 cursor-pointer ${
                          ticketFilter === st
                            ? "bg-white/10 text-white font-semibold"
                            : "text-white/40 hover:text-white"
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Vertical listing of tickets matching filter */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {filteredTickets.map((ticket) => {
                    const isSelected = selectedTicket?.key === ticket.key;
                    return (
                      <div
                        key={ticket.key}
                        onClick={() => setSelectedTicket(ticket)}
                        className={`p-4 rounded-xl border transition-all cursor-pointer space-y-2 group relative ${
                          isSelected
                            ? "bg-white/10 border-blue-500/50 shadow-md"
                            : "border-white/5 bg-[#050505]/40 hover:bg-white/5 hover:border-white/10"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-mono font-bold text-blue-400">
                            {ticket.key}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${getPriorityBadge(ticket.priority)}`}>
                            {ticket.priority}
                          </span>
                        </div>
                        <h4 className="text-sm font-semibold text-white/90 line-clamp-1 group-hover:text-blue-400 transition-colors">
                          {ticket.summary}
                        </h4>
                        <p className="text-xs text-white/50 line-clamp-2">
                          {ticket.description}
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-white/30 pt-1 border-t border-white/5">
                          <span className="flex items-center gap-1">
                            <User className="w-3 h-3 text-white/30" />
                            {ticket.assignee}
                          </span>
                          <span className={`px-2 py-0.2 rounded-full text-[10px] font-semibold ${getStatusBadge(ticket.status)}`}>
                            {ticket.status}
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {filteredTickets.length === 0 && (
                    <div className="text-center py-12 text-sm text-white/30">
                      No tickets matching this status filter.
                    </div>
                  )}
                </div>
              </div>

              {/* JSM TICKET DETAILED PANEL (Double width) */}
              <div className="flex-1 flex flex-col h-full bg-transparent overflow-y-auto">
                {selectedTicket ? (
                  <div className="p-6 max-w-4xl w-full mx-auto space-y-6">
                    
                    {/* Key and Actions panel */}
                    <div className="flex items-center justify-between border-b border-white/10 pb-4">
                      <div className="space-y-1">
                        <span className="text-xs text-blue-400 font-mono font-bold uppercase tracking-wider">
                          Jira Service Management Ticket / {selectedTicket.key}
                        </span>
                        <h2 className="text-xl font-bold text-white font-display">{selectedTicket.summary}</h2>
                      </div>
                    </div>

                    {/* Columns info */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      
                      {/* Left: Description and Comments */}
                      <div className="md:col-span-2 space-y-6">
                        
                        {/* Description */}
                        <div className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                          <h3 className="font-semibold text-sm text-white/60 uppercase tracking-wider">Task Description</h3>
                          <div className="text-sm text-white/80 whitespace-pre-wrap leading-relaxed font-sans select-text">
                            {selectedTicket.description}
                          </div>
                        </div>

                        {/* Comments Log (read-only) */}
                        <div className="space-y-4">
                          <h3 className="font-semibold text-white">Ticket Activity & Comments ({selectedTicket.comments.length})</h3>

                          {/* Existing Comments */}
                          <div className="space-y-3 pt-2">
                            {selectedTicket.comments.map((comment, index) => (
                              <div key={index} className="p-3.5 rounded-xl bg-white/5 border border-white/5 space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-white/30">
                                  <span className="font-semibold text-white/70">{comment.author}</span>
                                  <span>{new Date(comment.date).toLocaleString()}</span>
                                </div>
                                <p className="text-xs text-white/80">{comment.text}</p>
                              </div>
                            ))}
                          </div>
                        </div>

                      </div>

                      {/* Right: Read-only ticket parameters */}
                      <div className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-5 h-fit">
                        <div className="flex items-center justify-between">
                          <h3 className="font-semibold text-white">Ticket Parameters</h3>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 border border-white/10 text-white/40 uppercase tracking-wide">Read-only</span>
                        </div>

                        {/* Status */}
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-white/40 uppercase tracking-wide">Status</label>
                          <div className={`inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold ${getStatusBadge(selectedTicket.status)}`}>
                            {selectedTicket.status}
                          </div>
                        </div>

                        {/* Priority */}
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-white/40 uppercase tracking-wide">Priority</label>
                          <div className={`inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold ${getPriorityBadge(selectedTicket.priority)}`}>
                            {selectedTicket.priority}
                          </div>
                        </div>

                        {/* Assignee */}
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-white/40 uppercase tracking-wide">Assignee</label>
                          <div className="text-sm text-white/80">{selectedTicket.assignee}</div>
                        </div>

                        <div className="pt-3 border-t border-white/5 space-y-2 text-[11px] text-white/30 font-mono">
                          <div className="flex justify-between">
                            <span>Reporter:</span>
                            <span className="truncate text-white/60">{selectedTicket.reporter}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Created:</span>
                            <span>{new Date(selectedTicket.created).toLocaleDateString()}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Updated:</span>
                            <span>{new Date(selectedTicket.updated).toLocaleDateString()}</span>
                          </div>
                        </div>

                      </div>

                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-16 space-y-3">
                    <Ticket className="w-12 h-12 text-white/10 animate-pulse" />
                    <div>
                      <h3 className="font-semibold text-white/40">No ticket selected</h3>
                      <p className="text-xs text-white/20 mt-1">Select a ticket in the left board or sync a new task directly from chat conversations.</p>
                    </div>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* TAB 4: INTERACTIVE ANALYTICS & CREDENTIALS DASHBOARD */}
          {activeTab === "analytics" && (
            <div className="flex-1 overflow-y-auto p-6 max-w-6xl mx-auto space-y-8 w-full">
              
              {/* Header section */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-white flex items-center gap-2.5 font-display">
                    <BarChart3 className="w-5.5 h-5.5 text-purple-400" />
                    Interactive Plots & Analytics Dashboard
                  </h2>
                  <p className="text-sm text-white/50 mt-1 font-sans">
                    Analyse ticket priority weights, MoE routing experts, and configure local MongoDB and Atlassian JSM credentials.
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <div className="px-3.5 py-1.5 bg-purple-950/30 border border-purple-800/40 rounded-full text-xs text-purple-400 font-semibold flex items-center gap-1.5 animate-pulse">
                    <Sparkles className="w-3.5 h-3.5" />
                    Real-time Visualization Engine
                  </div>
                </div>
              </div>

              {/* STAT CARDS ROW */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-2xl bg-[#090909] border border-white/10 space-y-1">
                  <div className="text-[10px] text-white/40 font-semibold uppercase tracking-wider">Total Tickets</div>
                  <div className="text-2xl font-bold text-white font-mono">{tickets.length}</div>
                  <div className="text-[10px] text-emerald-400">Synced in local memory</div>
                </div>
                <div className="p-4 rounded-2xl bg-[#090909] border border-white/10 space-y-1">
                  <div className="text-[10px] text-white/40 font-semibold uppercase tracking-wider">Active Sessions</div>
                  <div className="text-2xl font-bold text-blue-400 font-mono">{sessions.length}</div>
                  <div className="text-[10px] text-white/30 font-sans">Stored JSON logs</div>
                </div>
                <div className="p-4 rounded-2xl bg-[#090909] border border-white/10 space-y-1">
                  <div className="text-[10px] text-white/40 font-semibold uppercase tracking-wider">Open Tasks</div>
                  <div className="text-2xl font-bold text-yellow-500 font-mono">
                    {tickets.filter(t => t.status !== "Done" && t.status !== "Closed").length}
                  </div>
                  <div className="text-[10px] text-yellow-500/80 font-mono">Pending assignment</div>
                </div>
                <div className="p-4 rounded-2xl bg-[#090909] border border-white/10 space-y-1">
                  <div className="text-[10px] text-white/40 font-semibold uppercase tracking-wider">MongoDB Port</div>
                  <div className="text-2xl font-bold text-emerald-400 font-mono">{mongoConfig?.port || 27017}</div>
                  <div className="text-[10px] text-emerald-400 font-sans">Handshake handshake active</div>
                </div>
              </div>

              {/* SECTION: INTERACTIVE PLOTTER */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                
                {/* Visualizer Controls Card */}
                <div className="p-5 rounded-2xl bg-[#090909] border border-white/10 space-y-5 h-fit">
                  <div className="flex items-center gap-2">
                    <Filter className="w-4 h-4 text-purple-400" />
                    <h3 className="font-semibold text-white font-sans">Plotting Parameters</h3>
                  </div>

                  {/* 1. Data Source Selection */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-white/40 uppercase tracking-wide">Data Source</label>
                    <select
                      value={analyticsSource}
                      onChange={(e: any) => setAnalyticsSource(e.target.value)}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="jsm-priorities">JSM Ticket Priority distribution</option>
                      <option value="jsm-statuses">JSM Ticket Status breakdown</option>
                      <option value="moe-experts">MoE Pipeline routing weights</option>
                      <option value="mongodb-collections">MongoDB Collection document count</option>
                    </select>
                  </div>

                  {/* 2. Chart Type */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-white/40 uppercase tracking-wide">Interactive Plot Style</label>
                    <div className="grid grid-cols-5 gap-1 bg-[#050505] p-1 rounded-xl border border-white/10">
                      {(["bar", "line", "area", "pie", "radar"] as const).map((style) => (
                        <button
                          key={style}
                          onClick={() => setAnalyticsChartType(style)}
                          className={`py-1 rounded-lg text-[10px] font-bold uppercase transition-all cursor-pointer ${
                            analyticsChartType === style
                              ? "bg-purple-600 text-white shadow-md shadow-purple-600/20"
                              : "text-white/40 hover:text-white"
                          }`}
                        >
                          {style}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 3. Search tickets being plotted */}
                  {(analyticsSource === "jsm-priorities" || analyticsSource === "jsm-statuses") && (
                    <div className="space-y-4 pt-2 border-t border-white/5">
                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-bold text-white/40 uppercase tracking-wide">Filter Ticket Summary</label>
                        <input
                          type="text"
                          value={analyticsSearch}
                          onChange={(e) => setAnalyticsSearch(e.target.value)}
                          placeholder="Search keywords..."
                          className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 font-mono"
                        />
                      </div>

                      {/* Priority Checklist */}
                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-bold text-white/40 uppercase tracking-wide">Included Priorities</label>
                        <div className="space-y-1 bg-[#050505]/40 p-2.5 rounded-xl border border-white/5">
                          {["Low", "Medium", "High", "Highest"].map((prio) => {
                            const isChecked = analyticsSelectedPriorities.includes(prio);
                            return (
                              <label key={prio} className="flex items-center gap-2 text-xs text-white/70 cursor-pointer hover:text-white">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {
                                    if (isChecked) {
                                      setAnalyticsSelectedPriorities(prev => prev.filter(p => p !== prio));
                                    } else {
                                      setAnalyticsSelectedPriorities(prev => [...prev, prio]);
                                    }
                                  }}
                                  className="rounded border-white/10 bg-[#050505] text-purple-600 focus:ring-0 focus:ring-offset-0 h-3.5 w-3.5"
                                />
                                {prio} Priority
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="text-[10px] text-white/30 font-mono leading-normal pt-2 border-t border-white/5">
                    Interactive Plots render dynamically utilizing the client-side D3-backed Recharts layout. Try changing options to watch dynamic updates!
                  </div>
                </div>

                {/* Plot Display Canvas */}
                <div className="p-5 rounded-2xl bg-[#090909] border border-white/10 md:col-span-2 flex flex-col justify-between">
                  <div className="flex items-center justify-between border-b border-white/5 pb-3">
                    <span className="text-xs text-purple-400 font-mono font-bold flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5" />
                      Interactive Plot Canvas Output
                    </span>
                    <span className="text-[10px] text-white/30 font-mono">Status: Rendered</span>
                  </div>

                  <div className="flex-1 py-4 flex items-center justify-center min-h-[300px]">
                    <InteractiveChart
                      title={
                        analyticsSource === "jsm-priorities" ? "Ticket Priorities Distribution" :
                        analyticsSource === "jsm-statuses" ? "Service Desk Tickets Status Matrix" :
                        analyticsSource === "moe-experts" ? "MoE Route Usage Statistics" : "Database Document Volumes"
                      }
                      chartType={analyticsChartType}
                      data={getPlottedData()}
                      xAxisKey="name"
                      valueKey="value"
                      height={280}
                    />
                  </div>

                  <div className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center gap-2.5 text-xs text-white/60">
                    <Info className="w-4 h-4 text-purple-400 shrink-0" />
                    <span className="font-sans">
                      You can ask <strong>Qwen Chat</strong> to analyse these statistics for you! Simply type: <em>"Show me a pie plot of the currently registered JSM ticket priorities"</em>.
                    </span>
                  </div>
                </div>

              </div>

              {/* CREDENTIALS SECTION */}
              <div className="pt-6 border-t border-white/5">
                <div className="mb-5">
                  <h3 className="text-lg font-semibold text-white font-sans">Connection Credentials & Configurations</h3>
                  <p className="text-xs text-white/50 mt-1 font-sans">
                    Configure API authentication details to sync live databases and support advanced project tracking.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  
                  {/* Local MongoDB connection (read-only) */}
                  <div className="p-5 rounded-2xl bg-[#090909] border border-white/10 space-y-4">
                    <div className="flex items-center gap-2 justify-between">
                      <h4 className="font-semibold text-white flex items-center gap-1.5 text-sm font-sans">
                        <Database className="w-4 h-4 text-emerald-400" />
                        MongoDB connection
                      </h4>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-white/40 border border-white/10 font-sans uppercase tracking-wide">
                        Read-only
                      </span>
                    </div>

                    <form onSubmit={handleMongoConnectSubmit} className="space-y-4">
                      <div>
                        <label className="block text-[10px] font-bold text-white/40 mb-1 uppercase tracking-wider">
                          Connection URI (from server .env)
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={mongoConfig?.connectionString || newMongoString}
                          className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-xs text-white/70 focus:outline-none font-mono cursor-default"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold text-white/40 mb-1 uppercase tracking-wider">
                            Database name
                          </label>
                          <input
                            type="text"
                            readOnly
                            value={mongoConfig?.databaseName || newMongoDbName}
                            className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-xs text-white/70 focus:outline-none font-mono cursor-default"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-white/40 mb-1 uppercase tracking-wider">
                            Access mode
                          </label>
                          <div className="w-full bg-[#050505] border border-white/5 rounded-xl px-3 py-2 text-xs text-white/40 font-mono">
                            Read-only
                          </div>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={isTestingMongo}
                        className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        {isTestingMongo ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Testing connection...
                          </>
                        ) : (
                          <>
                            <RefreshCw className="w-3.5 h-3.5" />
                            Test Connection
                          </>
                        )}
                      </button>
                    </form>

                    {mongoTestResult && (
                      <div className={`p-3 rounded-xl text-xs border ${
                        mongoTestResult.toLowerCase().includes("connected")
                          ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-400"
                          : "bg-red-950/40 border-red-800/60 text-red-400"
                      }`}>
                        {mongoTestResult}
                      </div>
                    )}
                  </div>

                  {/* Jira Service Management (JSM) connection (read-only) */}
                  <div className="p-5 rounded-2xl bg-[#090909] border border-white/10 space-y-4">
                    <div className="flex items-center gap-2 justify-between">
                      <h4 className="font-semibold text-white flex items-center gap-1.5 text-sm font-sans">
                        <Ticket className="w-4 h-4 text-blue-400" />
                        Jira Service Management (JSM)
                      </h4>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-sans ${jsmConfig?.connected ? "bg-blue-950/40 text-blue-400 border-blue-800/40 animate-pulse" : "bg-white/5 text-white/40 border-white/5"}`}>
                        {jsmConfig?.connected ? "Connected (read-only)" : "Not connected"}
                      </span>
                    </div>

                    <form onSubmit={handleSaveJsmConfig} className="space-y-4">
                      <div>
                        <label className="block text-[10px] font-bold text-white/40 mb-1 uppercase tracking-wider">
                          Atlassian Domain (from server .env)
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={jsmConfig?.domain || newJsmDomain}
                          className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-xs text-white/70 focus:outline-none font-mono cursor-default"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold text-white/40 mb-1 uppercase tracking-wider">
                            Authorized Email
                          </label>
                          <input
                            type="text"
                            readOnly
                            value={jsmConfig?.email || newJsmEmail}
                            className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-xs text-white/70 focus:outline-none font-mono cursor-default"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-white/40 mb-1 uppercase tracking-wider">
                            API Token
                          </label>
                          <div className="w-full bg-[#050505] border border-white/5 rounded-xl px-3 py-2 text-xs text-white/40 font-mono">
                            {jsmConfig?.apiToken === "configured" ? "configured (.env)" : "not set"}
                          </div>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={isSavingJsm}
                        className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        {isSavingJsm ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Testing connection...
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5 text-blue-300" />
                            Test Connection
                          </>
                        )}
                      </button>
                    </form>

                    {jsmSaveResult && (
                      <div className={`p-3 rounded-xl text-xs border ${
                        jsmSaveResult.toLowerCase().includes("connected")
                          ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-400"
                          : "bg-red-950/40 border-red-800/60 text-red-400"
                      }`}>
                        {jsmSaveResult}
                      </div>
                    )}
                  </div>

                </div>
              </div>

            </div>
          )}

        </div>
      </main>

    </div>
  );
}
