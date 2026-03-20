"use client";

import React, { useEffect, useState, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { getApiBaseUrl } from "../../lib/api";
import {
  ArrowLeft, Shield, Smartphone, Monitor, Globe, Clock,
  AlertTriangle, Filter, Calendar, X, ArrowDown, ArrowUp, ArrowUpDown,
  CheckCircle, User, MapPin, Activity, Maximize2
} from "lucide-react";
import {
  PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer
} from "recharts";
import WorldRegionMap from "../../components/WorldRegionMap";
import { format } from "date-fns";

interface LogEntry {
  os: string;
  src: string;
  duser: string;
  browser: string;
  is_mobile: boolean;
  is_anomaly: boolean;
  anomaly_reason?: string;
  anomaly_severity?: string; // 'critical' = must delete (red), 'warning' = investigate (orange)
  verified?: boolean;
  "@timestamp": string;
  device_status?: string;

  geo_city?: string;
  geo_country?: string;
  site?: string;

  raw_data: {
    count: number;
    doc_id: string;
    doc_index: string;
    agent_string: string;
  };
}

export default function UserDetailPage() {
  const params = useParams();
  const router = useRouter();
  // Decode User ID from URL
  const userId = decodeURIComponent(params?.id as string);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters State
  const [selectedDevice, setSelectedDevice] = useState<string>("All");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [showMapFullscreen, setShowMapFullscreen] = useState(false);

  // Fetch Data
  useEffect(() => {
    const fetchLogs = async () => {
      if (!userId) return;
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/user/${encodeURIComponent(userId)}`);
        if (!res.ok) {
          if (res.status === 404) {
            alert("User not found");
            router.push("/");
            return;
          }
          throw new Error("Failed to fetch user logs");
        }
        const data = await res.json();
        setLogs(data.data || []);
      } catch (error) {
        console.error("Failed to fetch logs:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchLogs();
  }, [userId]);

  const handleVerify = async (log: LogEntry) => {
    if (!confirm("Mark this event as verified? It will turn green to indicate it has been reviewed.")) return;

    try {
      const res = await fetch(`${getApiBaseUrl()}/api/logs/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doc_id: log.raw_data.doc_id,
          doc_index: log.raw_data.doc_index,
          agent: log.raw_data.agent_string,
        })
      });

      if (res.ok) {
        setLogs(prev => prev.map(l =>
          l === log ? { ...l, verified: true, is_anomaly: false } : l
        ));
      } else {
        const errorData = await res.json();
        alert(`Failed to verify: ${errorData.detail || "Unknown error"}`);
      }
    } catch (error) {
      console.error("Verify error:", error);
      alert("Failed to verify event.");
    }
  };

  const handleUnverify = async (log: LogEntry) => {
    if (!confirm("Revert this event back to trigger? It will be marked as suspicious again.")) return;

    try {
      const res = await fetch(`${getApiBaseUrl()}/api/logs/unverify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doc_id: log.raw_data.doc_id,
          doc_index: log.raw_data.doc_index,
          agent: log.raw_data.agent_string,
        })
      });

      if (res.ok) {
        setLogs(prev => prev.map(l =>
          l === log ? { ...l, verified: false, is_anomaly: true } : l
        ));
      } else {
        const errorData = await res.json();
        alert(`Failed to unverify: ${errorData.detail || "Unknown error"}`);
      }
    } catch (error) {
      console.error("Unverify error:", error);
      alert("Failed to unverify event.");
    }
  };

  const uniqueDevices = useMemo(() => Array.from(new Set(logs.map(l => l.os))), [logs]);

  const filteredAndSortedLogs = useMemo(() => {
    // 1. Filter
    const filtered = logs.filter(log => {
      const deviceMatch = selectedDevice === "All" || log.os === selectedDevice;
      let dateMatch = true;
      const logDate = new Date(log["@timestamp"]);

      if (startDate) {
        const start = new Date(startDate);
        start.setHours(0, 0, 0, 0);
        if (logDate < start) dateMatch = false;
      }

      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        if (logDate > end) dateMatch = false;
      }

      return deviceMatch && dateMatch;
    });

    // 2. Sort
    return filtered.sort((a, b) => {
      const dateA = new Date(a["@timestamp"]).getTime();
      const dateB = new Date(b["@timestamp"]).getTime();
      return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
    });

  }, [logs, selectedDevice, startDate, endDate, sortOrder]);

  const anomalyCount = filteredAndSortedLogs.filter(l => l.is_anomaly).length;

  // Pie Chart Data
  const osCount = filteredAndSortedLogs.reduce((acc, log) => {
    acc[log.os] = (acc[log.os] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  const osChartData = Object.keys(osCount).map(k => ({ name: k, value: osCount[k] })).sort((a, b) => b.value - a.value);

  const COLORS = ["#3B82F6", "#8B5CF6", "#F59E0B", "#10B981", "#EF4444", "#F97316"];

  if (loading) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="w-16 h-16 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin"></div>
        <p className="text-slate-500 font-medium animate-pulse">Loading User Profile...</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50/50 p-6 md:p-8 font-sans text-slate-800 selection:bg-blue-200 relative">
      {/* Decorative Background */}
      <div className="absolute top-0 left-0 w-full h-80 bg-gradient-to-b from-blue-100/40 to-transparent -z-10 pointer-events-none" />

      {/* Back Button */}
      <button
        onClick={() => router.push("/")}
        className="mb-8 inline-flex items-center text-sm font-semibold text-slate-500 hover:text-slate-800 transition-colors group"
      >
        <div className="p-1.5 rounded-md bg-white border border-slate-200 group-hover:bg-slate-100 transition-colors mr-2">
          <ArrowLeft className="w-4 h-4" />
        </div>
        Back to Dashboard
      </button>

      {/* Header Profile Card */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200/60 mb-8 relative overflow-hidden group">
        <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-bl from-blue-50 to-transparent rounded-full -mr-20 -mt-20 opacity-50 pointer-events-none"></div>

        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 relative z-10">
          <div className="flex items-center gap-6">
            <div className="h-20 w-20 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-[1.5rem] shadow-lg shadow-blue-500/30 flex items-center justify-center text-white text-3xl font-black transform transition-transform group-hover:scale-105">
              {userId ? userId.charAt(0).toUpperCase() : <User size={36} />}
            </div>
            <div>
              <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">{userId}</h1>
              <p className="text-slate-500 font-medium flex items-center gap-2 mt-1">
                <Shield className="w-4 h-4 text-blue-400" /> Security Profile & Activity Log
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            {anomalyCount > 0 ? (
              <div className="px-5 py-3 bg-rose-50/80 text-rose-700 rounded-2xl border border-rose-200/60 flex items-center gap-3 shadow-sm">
                <span className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500"></span>
                </span>
                <span className="font-extrabold">{anomalyCount} Suspicious Events</span>
              </div>
            ) : (
              <div className="px-5 py-3 bg-emerald-50/80 text-emerald-700 rounded-2xl border border-emerald-200/60 flex items-center gap-3 shadow-sm">
                <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center -ml-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600" />
                </div>
                <span className="font-extrabold">Status Normal</span>
              </div>
            )}
          </div>
        </div>

        {/* Filters Section */}
        <div className="mt-8 pt-6 border-t border-slate-100/80">
          <div className="flex flex-col lg:flex-row gap-8">
            {/* Device Filter */}
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-3">
                <Filter className="w-4 h-4 text-slate-400" />
                <h3 className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Platform Filter</h3>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  onClick={() => setSelectedDevice("All")}
                  className={`px-4 py-2 rounded-xl text-sm font-bold transition-all shadow-sm active:scale-95
                    ${selectedDevice === "All"
                      ? "bg-slate-800 text-white border-transparent"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 hover:border-slate-300"}`}
                >
                  All Devices
                </button>
                {uniqueDevices.map((dev) => (
                  <button
                    key={dev}
                    onClick={() => setSelectedDevice(dev)}
                    className={`inline-flex items-center px-4 py-2 rounded-xl text-sm font-bold transition-all shadow-sm active:scale-95
                      ${selectedDevice === dev
                        ? "bg-blue-600 text-white border-transparent shadow-blue-500/20"
                        : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 hover:border-slate-300"}`}
                  >
                    {dev.includes("Windows") || dev.includes("Mac") ? <Monitor className="w-4 h-4 mr-2 opacity-80" /> : <Smartphone className="w-4 h-4 mr-2 opacity-80" />}
                    {dev}
                  </button>
                ))}
              </div>
            </div>

            {/* Date Range Filter */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Calendar className="w-4 h-4 text-slate-400" />
                <h3 className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Time Range</h3>
              </div>
              <div className="flex items-center gap-3 bg-slate-50/80 p-1.5 rounded-2xl border border-slate-200/80 shadow-sm">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-white border text-slate-700 text-sm font-semibold px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all cursor-pointer"
                />
                <span className="text-slate-400 text-sm font-black mx-1">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-white border text-slate-700 text-sm font-semibold px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all cursor-pointer"
                />
                {(startDate || endDate) && (
                  <button
                    onClick={() => { setStartDate(""); setEndDate(""); }}
                    className="p-2 ml-1 hover:bg-slate-200/50 rounded-xl text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Map Modal */}
      {showMapFullscreen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 md:p-8" onClick={() => setShowMapFullscreen(false)}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-7xl max-h-[90vh] overflow-auto relative" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm px-8 py-5 border-b border-slate-100 rounded-t-3xl flex items-center justify-between">
              <h3 className="font-extrabold text-slate-800 flex items-center gap-2.5 text-xl">
                <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center">
                  <MapPin className="w-5 h-5 text-blue-500" />
                </div>
                Login Regions
              </h3>
              <button
                onClick={() => setShowMapFullscreen(false)}
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 transition-colors active:scale-95"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 md:p-8">
              <WorldRegionMap logs={filteredAndSortedLogs} />
            </div>
          </div>
        </div>
      )}

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        {/* Region Map */}
        <div className="bg-white p-7 rounded-3xl shadow-sm border border-slate-200/60 hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-6">
            <h3 className="font-extrabold text-slate-800 flex items-center gap-2.5 text-lg">
              <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center">
                <MapPin className="w-5 h-5 text-blue-500" />
              </div>
              Login Regions
            </h3>
            <button
              onClick={() => setShowMapFullscreen(true)}
              className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-400 hover:text-slate-600 transition-all active:scale-95 shadow-sm"
              title="View fullscreen"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
          <div className="min-h-[200px] bg-slate-50/50 rounded-2xl p-2 border border-slate-100/50">
            <WorldRegionMap logs={filteredAndSortedLogs} />
          </div>
        </div>

        {/* Device Pie Chart */}
        <div className="bg-white p-7 rounded-3xl shadow-sm border border-slate-200/60 hover:shadow-md transition-shadow">
          <h3 className="font-extrabold text-slate-800 mb-6 flex items-center gap-2.5 text-lg">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 flex items-center justify-center">
              <Smartphone className="w-5 h-5 text-indigo-500" />
            </div>
            Device Distribution
          </h3>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={osChartData}
                  cx="50%" cy="50%"
                  innerRadius={65}
                  outerRadius={90}
                  paddingAngle={6}
                  dataKey="value"
                  stroke="none"
                >
                  {osChartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} strokeWidth={0} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 40px rgba(0,0,0,0.1)' }}
                  itemStyle={{ fontWeight: 600, color: '#334155' }}
                />
                <Legend verticalAlign="middle" align="right" layout="vertical" iconType="circle" formatter={(val) => <span className="text-sm font-bold text-slate-600 ml-1.5">{val}</span>} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Activity Timeline List */}
      <div className="bg-white rounded-3xl shadow-sm border border-slate-200/60 overflow-hidden flex flex-col">
        {/* Header + Sort Button */}
        <div className="p-6 md:px-8 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-slate-50 flex items-center justify-center border border-slate-100">
              <Activity className="w-6 h-6 text-slate-600" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-800 text-lg">Detailed Activity Log</h3>
              <p className="text-sm font-semibold text-slate-500">{filteredAndSortedLogs.length} events recorded</p>
            </div>
          </div>

          <button
            onClick={() => setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
            className="flex items-center gap-2.5 px-4 py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-sm font-bold text-slate-600 transition-colors active:scale-95 shadow-sm"
          >
            <ArrowUpDown className="w-4 h-4 opacity-70" />
            <span>{sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}</span>
            {sortOrder === 'desc' ? <ArrowDown className="w-4 h-4 text-blue-500" /> : <ArrowUp className="w-4 h-4 text-orange-500" />}
          </button>
        </div>

        <div className="p-6 md:p-8">
          {filteredAndSortedLogs.length === 0 ? (
            <div className="text-center py-16">
              <div className="w-20 h-20 rounded-[2rem] bg-slate-50 flex items-center justify-center mx-auto mb-5 border border-slate-100">
                <Filter className="w-10 h-10 text-slate-300" />
              </div>
              <h4 className="text-xl font-extrabold text-slate-800 mb-2">No activity found</h4>
              <p className="text-slate-500 font-medium">Try adjusting your filters to see more results.</p>
            </div>
          ) : (
            <div className="relative border-l-[3px] border-slate-100 ml-4 space-y-6 lg:ml-6 pb-4">
              {filteredAndSortedLogs.map((log, index) => (
                <div key={index} className="relative pl-8 md:pl-10 group/item">
                  {/* Timeline Dot */}
                  <div className={`absolute -left-[11px] top-4 h-5 w-5 rounded-full border-[4px] border-white shadow-sm transition-transform group-hover/item:scale-125
                    ${log.verified
                      ? 'bg-emerald-500'
                      : log.is_anomaly
                        ? (log.anomaly_severity === 'critical'
                          ? 'bg-red-500'
                          : 'bg-orange-500')
                        : 'bg-blue-400'}`}
                  >
                    {!log.verified && log.is_anomaly && log.anomaly_severity === 'critical' && (
                      <span className="absolute -inset-1 rounded-full bg-red-400 opacity-40 animate-ping"></span>
                    )}
                  </div>

                  {/* Event Card */}
                  <div className={`flex flex-col lg:flex-row lg:justify-between lg:items-center p-5 rounded-3xl transition-all border shadow-sm hover:shadow-md
                      ${log.verified
                      ? 'bg-emerald-50/30 border-emerald-100/50 hover:border-emerald-200'
                      : log.is_anomaly
                        ? (log.anomaly_severity === 'critical'
                          ? 'bg-rose-50/30 border-rose-100 hover:border-rose-200'
                          : 'bg-orange-50/30 border-orange-100 hover:border-orange-200')
                        : 'bg-white border-slate-100 hover:border-slate-200 hover:bg-slate-50/50'}`}>

                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-3 mb-2.5">
                        <h4 className="font-extrabold text-slate-800 text-lg">{log.os}</h4>
                        {log.verified ? (
                          <span className="px-2.5 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-700 shadow-sm flex items-center gap-1">
                            <CheckCircle className="w-3.5 h-3.5" /> Verified Target
                          </span>
                        ) : log.is_anomaly && (
                          <span className={`px-2.5 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider shadow-sm flex items-center gap-1.5 ${log.anomaly_severity === 'critical'
                            ? 'bg-rose-100 text-rose-700 border border-rose-200/60'
                            : 'bg-orange-100 text-orange-700 border border-orange-200/60'
                            }`}>
                            {log.anomaly_severity === 'critical' && <AlertTriangle className="w-3.5 h-3.5" />}
                            {log.anomaly_reason}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mt-3">
                        <div className="flex items-center gap-1.5 bg-slate-50/80 px-2.5 py-1.5 rounded-lg border border-slate-200/60 text-xs font-bold text-slate-600">
                          <Monitor className="w-3.5 h-3.5 opacity-60" />
                          {log.browser}
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-500 text-xs font-bold font-mono bg-slate-50/80 px-2.5 py-1.5 rounded-lg border border-slate-200/60">
                          <Globe className="w-3.5 h-3.5 opacity-60" /> {log.src}
                        </div>
                        {(() => {
                          const validParts = [log.geo_city, log.geo_country]
                            .filter(s => s && s !== 'Unknown');
                          if (validParts.length === 0) return null;
                          return (
                            <div className="flex items-center gap-1.5 text-slate-500 text-xs font-bold">
                              <MapPin className="w-3.5 h-3.5 text-slate-400" />
                              {validParts.join(", ")}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="mt-5 lg:mt-0 flex flex-row lg:flex-col justify-between items-center lg:items-end gap-3 pl-0 lg:pl-6 lg:border-l border-slate-100 ml-0 lg:ml-6 min-w-[140px]">
                      <div className="text-right">
                        <div className="flex items-center text-sm font-bold text-slate-700 gap-1.5 mb-0.5">
                          <Clock className="w-4 h-4 text-blue-500" />
                          {format(new Date(log["@timestamp"]), "dd MMM yyyy")}
                        </div>
                        <div className="text-xs font-black font-mono text-slate-400 uppercase tracking-widest pl-5">
                          {format(new Date(log["@timestamp"]), "HH:mm:ss")}
                        </div>
                      </div>

                      {/* Verify Button - only show for anomalous, non-verified events */}
                      {log.is_anomaly && !log.verified && (
                        <button
                          onClick={() => handleVerify(log)}
                          className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 bg-white border border-emerald-200 transition-all px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-bold shadow-sm active:scale-95 group/verify"
                        >
                          <CheckCircle className="w-4 h-4 group-hover/verify:scale-110 transition-transform" /> Mark Safe
                        </button>
                      )}
                      {log.verified && (
                        <button
                          onClick={() => handleUnverify(log)}
                          className="text-emerald-500 hover:text-orange-600 bg-emerald-50 hover:bg-orange-50 px-3 py-1.5 rounded-xl border border-emerald-100 hover:border-orange-200 flex items-center gap-1.5 font-bold text-xs transition-all active:scale-95 cursor-pointer"
                          title="Click to revert back to trigger"
                        >
                          <CheckCircle className="w-4 h-4" /> Cleared
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}