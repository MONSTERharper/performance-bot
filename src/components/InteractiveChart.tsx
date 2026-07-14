import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar
} from "recharts";
import { BarChart3, PieChart as PieIcon, TrendingUp, Zap, HelpCircle } from "lucide-react";

export interface ChartDataPoint {
  name: string;
  value: number;
  [key: string]: any;
}

interface InteractiveChartProps {
  title?: string;
  chartType: "bar" | "line" | "pie" | "area" | "radar" | string;
  data: ChartDataPoint[];
  xAxisKey?: string;
  valueKey?: string;
  colors?: string[];
  height?: number;
}

export default function InteractiveChart({
  title,
  chartType = "bar",
  data = [],
  xAxisKey = "name",
  valueKey = "value",
  colors = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#ef4444", "#06b6d4"],
  height = 300
}: InteractiveChartProps) {
  
  if (!data || data.length === 0) {
    return (
      <div 
        id="chart-empty-state"
        className="w-full flex flex-col items-center justify-center p-8 border border-white/5 bg-[#0a0a0a] rounded-2xl text-center space-y-2 min-h-[200px]"
      >
        <HelpCircle className="w-8 h-8 text-white/20 animate-pulse" />
        <p className="text-sm font-semibold text-white/50">No data points available to plot</p>
        <p className="text-xs text-white/30">Query the database or update ticket lists to populate this diagram.</p>
      </div>
    );
  }

  // Formatting tooltips with clean styles
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-[#111] border border-white/10 rounded-xl p-3 shadow-2xl font-sans text-xs">
          <p className="font-bold text-white mb-1">{label}</p>
          <div className="space-y-1">
            {payload.map((pld: any, index: number) => (
              <p key={index} style={{ color: pld.color || pld.fill || "#3b82f6" }} className="font-mono flex items-center gap-1.5 font-medium">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: pld.color || pld.fill || "#3b82f6" }}></span>
                {pld.name || "Value"}: <span className="font-bold text-white">{pld.value}</span>
              </p>
            ))}
          </div>
        </div>
      );
    }
    return null;
  };

  const getChartIcon = () => {
    switch (chartType.toLowerCase()) {
      case "pie":
        return <PieIcon className="w-4 h-4 text-purple-400" />;
      case "line":
        return <TrendingUp className="w-4 h-4 text-sky-400" />;
      case "area":
        return <Zap className="w-4 h-4 text-yellow-400" />;
      default:
        return <BarChart3 className="w-4 h-4 text-blue-400" />;
    }
  };

  return (
    <div 
      id={`interactive-chart-${title?.toLowerCase().replace(/\s+/g, "-") || "plot"}`}
      className="p-5 rounded-2xl bg-[#0a0a0a]/80 border border-white/5 hover:border-white/10 transition-all shadow-2xl flex flex-col space-y-4"
    >
      {title && (
        <div className="flex items-center justify-between border-b border-white/5 pb-3">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-white/5 border border-white/10">
              {getChartIcon()}
            </div>
            <h4 className="text-sm font-semibold text-white tracking-wide">{title}</h4>
          </div>
          <span className="px-2 py-0.5 rounded text-[9px] font-bold font-mono uppercase bg-white/5 border border-white/10 text-white/50">
            {chartType}
          </span>
        </div>
      )}

      <div className="w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {(() => {
            const normalizedType = chartType.toLowerCase();

            if (normalizedType === "pie") {
              return (
                <PieChart>
                  <Pie
                    data={data}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={90}
                    paddingAngle={4}
                    dataKey={valueKey}
                    nameKey={xAxisKey}
                    label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                    labelLine={false}
                  >
                    {data.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color || colors[index % colors.length]} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} />
                  <Legend 
                    verticalAlign="bottom" 
                    height={36}
                    iconType="circle"
                    iconSize={8}
                    wrapperStyle={{ fontSize: "11px", color: "rgba(255,255,255,0.6)" }}
                  />
                </PieChart>
              );
            }

            if (normalizedType === "line") {
              return (
                <LineChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" vertical={false} />
                  <XAxis 
                    dataKey={xAxisKey} 
                    stroke="rgba(255,255,255,0.3)" 
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis 
                    stroke="rgba(255,255,255,0.3)" 
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Line 
                    type="monotone" 
                    dataKey={valueKey} 
                    stroke="#2563eb" 
                    strokeWidth={3}
                    activeDot={{ r: 6 }}
                    dot={{ stroke: '#2563eb', strokeWidth: 2, r: 4, fill: '#0a0a0a' }}
                  />
                </LineChart>
              );
            }

            if (normalizedType === "area") {
              return (
                <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.4}/>
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" vertical={false} />
                  <XAxis 
                    dataKey={xAxisKey} 
                    stroke="rgba(255,255,255,0.3)" 
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis 
                    stroke="rgba(255,255,255,0.3)" 
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Area 
                    type="monotone" 
                    dataKey={valueKey} 
                    stroke="#3b82f6" 
                    fillOpacity={1} 
                    fill="url(#colorArea)" 
                    strokeWidth={2.5}
                  />
                </AreaChart>
              );
            }

            if (normalizedType === "radar") {
              return (
                <RadarChart cx="50%" cy="50%" outerRadius="80%" data={data}>
                  <PolarGrid stroke="rgba(255,255,255,0.05)" />
                  <PolarAngleAxis dataKey={xAxisKey} stroke="rgba(255,255,255,0.4)" fontSize={10} />
                  <PolarRadiusAxis stroke="rgba(255,255,255,0.2)" fontSize={8} />
                  <Radar
                    name="Metrics Value"
                    dataKey={valueKey}
                    stroke="#8b5cf6"
                    fill="#8b5cf6"
                    fillOpacity={0.25}
                  />
                  <Tooltip content={<CustomTooltip />} />
                </RadarChart>
              );
            }

            // Default: Bar Chart
            return (
              <BarChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" vertical={false} />
                <XAxis 
                  dataKey={xAxisKey} 
                  stroke="rgba(255,255,255,0.3)" 
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis 
                  stroke="rgba(255,255,255,0.3)" 
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<CustomTooltip />} />
                <Bar 
                  dataKey={valueKey} 
                  radius={[4, 4, 0, 0]}
                >
                  {data.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color || colors[index % colors.length]} />
                  ))}
                </Bar>
              </BarChart>
            );
          })()}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
