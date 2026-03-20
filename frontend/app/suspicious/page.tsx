"use client";

import React, { useEffect, useState, useMemo, useRef } from "react";
import Link from "next/link";
import { getApiBaseUrl } from "../lib/api";
import {
  ShieldAlert, AlertTriangle, ArrowLeft, Search,
  MapPin, Clock, Server, User, Eye, CheckCircle,
  ChevronLeft, ChevronRight, X, Loader2, Filter
} from "lucide-react";
import { format } from "date-fns";

// Use same Interface
interface LogEntry {
  "@timestamp": string;
  duser: string;
  os: string;
  browser: string;
  src: string;
  site: string;
  action: string;
  is_mobile: boolean;
  is_anomaly: boolean;
  anomaly_reason?: string;
  anomaly_severity?: string;
  device_status?: string;
  raw_data?: any;
}

export default function SuspiciousPage() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedSite, setSelectedSite] = useState("");
  const [selectedReason, setSelectedReason] = useState("");
  const [totalHits, setTotalHits] = useState(0);

  // WI Check All state
  const [wiStatuses, setWiStatuses] = useState<Record<string, "loading" | "found" | "not_found" | "expired" | "limit" | "error">>({});
  const [wiCheckAllRunning, setWiCheckAllRunning] = useState(false);
  const [wiCheckAllProgress, setWiCheckAllProgress] = useState({ current: 0, total: 0 });
  const wiCheckAllAbort = useRef(false);

  // Fetch WI statuses from server on mount (shared cache)
  useEffect(() => {
    fetch(`${getApiBaseUrl()}/api/whiteintel/statuses`)
      .then(res => res.json())
      .then(data => {
        const serverStatuses = data.statuses || {};
        // Pre-populate wiStatuses from server cache
        const initial: Record<string, any> = {};
        for (const [email, status] of Object.entries(serverStatuses)) {
          initial[email] = status as any;
        }
        setWiStatuses(prev => ({ ...initial, ...prev }));
      })
      .catch(err => console.error("Failed to fetch WI statuses:", err));
  }, []);

  // Pagination State
  const [page, setPage] = useState(1);
  const [pageSize] = useState(100);
  const [totalPages, setTotalPages] = useState(1);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    const fetchLogs = async () => {
      try {
        setLoading(true);
        const params = new URLSearchParams({
          only_suspicious: "true",
          page: page.toString(),
          size: pageSize.toString(),
        });
        if (selectedSite) {
          params.append("site", selectedSite);
        }
        if (debouncedSearch) {
          params.append("search", debouncedSearch);
        }
        if (selectedReason) {
          params.append("reason", selectedReason);
        }
        const res = await fetch(`${getApiBaseUrl()}/api/logs?${params}`);
        const data = await res.json();
        setLogs(data.data || []);
        setStats(data.stats);
        setTotalHits(data.total);
        setTotalPages(data.total_pages || 1);
      } catch (error) {
        console.error("Failed to fetch logs:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchLogs();
  }, [selectedSite, page, pageSize, debouncedSearch, selectedReason]);

  // Reset page when site or reason changes
  useEffect(() => {
    setPage(1);
  }, [selectedSite, selectedReason]);

  // Statistics
  const totalAlerts = totalHits;
  const affectedUsers = totalHits;

  // หา Reason ที่พบบ่อยที่สุด
  const topReason = useMemo(() => {
    if (!stats) return "-";
    const reasonsMap = selectedSite
      ? stats?.site_reasons?.[selectedSite] || {}
      : stats?.reasons || {};
    const entries = Object.entries(reasonsMap) as [string, { count: number; hasCritical: boolean }][];
    if (entries.length === 0) return "-";
    return entries.sort((a, b) => b[1].count - a[1].count)[0][0];
  }, [stats, selectedSite]);

  // Collect unique reasons for filter dropdown (with critical flag)
  const uniqueReasons = useMemo(() => {
    const reasonsMap = selectedSite
      ? stats?.site_reasons?.[selectedSite] || {}
      : stats?.reasons || {};
    return Object.entries(reasonsMap)
      .map(([reason, info]) => [reason, info] as [string, { count: number; hasCritical: boolean }])
      .sort((a, b) => b[1].count - a[1].count);
  }, [stats, selectedSite]);

  // Backend now filters by reason
  const filteredLogs = logs;

  if (loading && logs.length === 0) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="w-10 h-10 text-red-600 animate-spin" />
        <p className="text-slate-500 font-medium animate-pulse">Scanning for threats...</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50/50 p-6 md:p-8 font-sans text-slate-800 selection:bg-red-200 relative">
      {/* Decorative Background gradient */}
      <div className="absolute top-0 left-0 w-full h-96 bg-gradient-to-b from-red-100/40 to-transparent -z-10 pointer-events-none" />

      {/* Header & Navigation */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-10">
        <div>
          <Link href="/" className="inline-flex items-center text-sm font-semibold text-slate-500 hover:text-slate-800 mb-4 transition-colors group">
            <div className="p-1.5 rounded-md bg-white border border-slate-200 group-hover:bg-slate-100 transition-colors mr-2">
              <ArrowLeft className="w-4 h-4" />
            </div>
            Back to Dashboard
          </Link>
          <h1 className="text-3xl font-extrabold flex items-center gap-4 text-slate-900 tracking-tight">
            <div className="p-2.5 bg-gradient-to-br from-red-500 to-rose-600 rounded-2xl shadow-lg shadow-red-500/30">
              <ShieldAlert className="text-white w-7 h-7" />
            </div>
            Suspicious Activity
          </h1>
          <p className="text-sm text-slate-500 mt-2 font-medium">Real-time alerts requiring immediate investigation.</p>
        </div>

        <div className="flex flex-col gap-4 items-end w-full md:w-auto">
          {/* Filters & Search */}
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-end">
            <select
              value={selectedSite}
              onChange={(e) => setSelectedSite(e.target.value)}
              className="px-4 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-bold text-slate-700 focus:ring-4 focus:ring-red-500/10 focus:border-red-500 outline-none shadow-sm transition-all cursor-pointer hover:border-slate-300"
            >
              <option value="">All Sites</option>
              {stats?.sites?.map((s: string) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              value={selectedReason}
              onChange={(e) => setSelectedReason(e.target.value)}
              className="px-4 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-bold text-slate-700 focus:ring-4 focus:ring-red-500/10 focus:border-red-500 outline-none shadow-sm transition-all cursor-pointer hover:border-slate-300 max-w-[200px] truncate"
            >
              <option value="">All Risk Reasons</option>
              {uniqueReasons.map(([reason, info]) => (
                <option key={reason} value={reason}>{reason} ({(info as any).count}){(info as any).hasCritical ? ' ⚠' : ''}</option>
              ))}
            </select>

            <div className="relative w-full md:w-72 group">
              {loading && debouncedSearch ? (
                <Loader2 className="absolute left-4 top-3.5 w-5 h-5 text-red-500 animate-spin" />
              ) : (
                <Search className="absolute left-4 top-3.5 w-5 h-5 text-slate-400 group-focus-within:text-red-500 transition-colors" />
              )}
              <input
                type="text"
                placeholder="Search user or IP..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-12 pr-10 py-3 bg-white border border-slate-200 rounded-2xl text-sm focus:outline-none focus:ring-4 focus:ring-red-500/10 focus:border-red-500 transition-all shadow-sm font-medium"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm("")}
                  className="absolute right-3 top-3 p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                  title="Clear search"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>

          {/* Bulk Actions */}
          <div className="flex items-center gap-3">
            {/* WI Check All */}
            <button
              onClick={async () => {
                if (wiCheckAllRunning) {
                  wiCheckAllAbort.current = true;
                  return;
                }
                wiCheckAllAbort.current = false;
                setWiCheckAllRunning(true);
                const logsToCheck = filteredLogs;
                setWiCheckAllProgress({ current: 0, total: logsToCheck.length });

                for (let i = 0; i < logsToCheck.length; i++) {
                  if (wiCheckAllAbort.current) break;
                  const log = logsToCheck[i];
                  const key = `${log.duser}__${log.site || "N/A"}`;
                  setWiStatuses(prev => ({ ...prev, [key]: "loading" }));
                  setWiCheckAllProgress({ current: i + 1, total: logsToCheck.length });

                  try {
                    const res = await fetch(`${getApiBaseUrl()}/api/whiteintel/check`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ user: log.duser }),
                    });
                    const data = await res.json();
                    let result: "found" | "not_found" | "expired" | "limit" | "error" = "not_found";
                    if (data.WI_found === true) {
                      result = "found";
                    } else if (data.WI_found === "expired") {
                      result = "expired";
                    } else if (data.WI_found === "limit") {
                      result = "limit";
                    } else if (data.error || data.WI_found === "error" || data.WI_found === undefined) {
                      result = "error";
                    }
                    setWiStatuses(prev => ({ ...prev, [key]: result }));
                    // No need to save — backend auto-saves to server cache
                  } catch {
                    setWiStatuses(prev => ({ ...prev, [key]: "error" }));
                  }

                  // Delay 1.5 seconds between each request (reduced: round-robin spreads load across accounts)
                  if (i < logsToCheck.length - 1 && !wiCheckAllAbort.current) {
                    await new Promise(r => setTimeout(r, 1500));
                  }
                }
                setWiCheckAllRunning(false);
              }}
              disabled={filteredLogs.length === 0}
              className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm flex items-center gap-2 active:scale-95 ${wiCheckAllRunning
                ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20'
                : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-500/20'
                } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {wiCheckAllRunning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Checking {wiCheckAllProgress.current}/{wiCheckAllProgress.total}... (Click to Stop)
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  WI Check All
                </>
              )}
            </button>

            {/* Bulk Approve */}
            {selectedSite && (
              <button
                onClick={async () => {
                  if (!confirm(`Are you sure you want to approve ALL devices in site '${selectedSite}'?`)) return;

                  try {
                    setLoading(true);
                    const res = await fetch(`${getApiBaseUrl()}/api/logs/approve_site`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ site: selectedSite })
                    });

                    if (res.ok) {
                      alert(`Successfully approved all devices in ${selectedSite}`);
                      window.location.reload();
                    } else {
                      const err = await res.json();
                      alert("Failed: " + err.detail);
                    }
                  } catch (e) {
                    console.error(e);
                    alert("Error processing request");
                  } finally {
                    setLoading(false);
                  }
                }}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm shadow-emerald-500/20 flex items-center gap-2 active:scale-95"
              >
                <CheckCircle className="w-4 h-4" />
                Approve All in {selectedSite}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <AlertCard
          title="Active Alerts"
          value={totalAlerts}
          icon={<AlertTriangle />}
          color="text-red-600"
          bg="bg-red-50/80"
          border="border-red-100"
        />
        <AlertCard
          title="Affected Users"
          value={affectedUsers}
          icon={<User />}
          color="text-orange-600"
          bg="bg-orange-50/80"
          border="border-orange-100"
        />
        <div className="relative overflow-hidden bg-white p-7 rounded-3xl border border-slate-200/60 shadow-sm hover:shadow-lg transition-all duration-300 group">
          <div className="flex items-center gap-5 relative z-10">
            <div className="w-16 h-16 rounded-[1.25rem] flex items-center justify-center bg-slate-100 text-slate-600 transition-transform duration-300 group-hover:scale-110 shadow-inner">
              <Filter size={30} strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-500 mb-1 tracking-wide">Top Risk Factor</p>
              <h3 className="text-xl font-extrabold text-slate-900 line-clamp-2" title={topReason}>
                {topReason}
              </h3>
            </div>
          </div>
        </div>
      </div>

      {/* Suspicious List Table */}
      <div className="bg-white rounded-3xl shadow-sm border border-slate-200/60 overflow-hidden flex flex-col">
        <div className="p-6 md:px-8 md:py-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-red-50/80 flex items-center justify-center relative">
              <span className="absolute w-full h-full rounded-full bg-red-400 opacity-20 animate-ping"></span>
              <AlertTriangle className="w-6 h-6 text-red-600" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-800 text-lg">Incident Log</h3>
              <p className="text-sm text-slate-500 font-semibold">{totalHits.toLocaleString()} active alerts</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-slate-500 px-4 py-2 bg-slate-50/80 rounded-xl border border-slate-200/80">
              Page {page} of {totalPages}
            </span>
            <span className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl text-rose-600 uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>
              Live Data
            </span>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="p-20 text-center text-slate-400 flex flex-col items-center">
            {debouncedSearch ? (
              <>
                <div className="w-20 h-20 rounded-[2rem] bg-slate-100 flex items-center justify-center mb-4">
                  <Search className="w-10 h-10 text-slate-300" />
                </div>
                <h3 className="text-xl font-extrabold text-slate-800 mb-2">No alerts found</h3>
                <p className="text-sm font-medium">No results matching <strong className="text-slate-700">"{debouncedSearch}"</strong>.</p>
              </>
            ) : (
              <>
                <div className="w-20 h-20 rounded-[2rem] bg-emerald-50 flex items-center justify-center mb-4 border border-emerald-100">
                  <CheckCircle className="w-10 h-10 text-emerald-500" />
                </div>
                <h3 className="text-xl font-extrabold text-slate-800 mb-2">No Threats Detected</h3>
                <p className="text-sm font-medium">Everything looks clean and secure at the moment.</p>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse table-fixed">
              <thead>
                <tr className="bg-slate-50/50 text-xs uppercase text-slate-400 border-b border-slate-100/80">
                  <th className="px-3 py-4 font-bold tracking-widest w-[10%]">Detected At</th>
                  <th className="px-3 py-4 font-bold tracking-widest text-red-600 w-[22%]">Risk Reason</th>
                  <th className="px-3 py-4 font-bold tracking-widest w-[15%]">User</th>
                  <th className="px-3 py-4 font-bold tracking-widest w-[13%]">IP Address</th>
                  <th className="px-3 py-4 font-bold tracking-widest w-[13%]">Device / Browser</th>
                  <th className="px-3 py-4 font-bold tracking-widest w-[10%]">Location (Site)</th>
                  <th className="px-3 py-4 font-bold tracking-widest text-center w-[17%]">Action</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-slate-100/60">
                {filteredLogs.map((log, index) => (
                  <tr key={index} className="hover:bg-slate-50/60 transition-colors group">
                    <td className="px-3 py-3 text-slate-500 font-semibold">
                      <div className="flex items-center gap-1.5">
                        <div className="w-7 h-7 rounded-lg bg-orange-50 flex items-center justify-center border border-orange-100/50 flex-shrink-0">
                          <Clock className="w-3.5 h-3.5 text-orange-500" />
                        </div>
                        <span className="text-xs whitespace-nowrap">{format(new Date(log["@timestamp"]), "dd MMM, HH:mm")}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border shadow-sm break-words whitespace-normal ${log.anomaly_severity === 'critical'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : 'bg-orange-50 text-orange-700 border-orange-200'
                        }`}>
                        {log.anomaly_severity === 'critical' && <span className="relative flex h-2 w-2 flex-shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                        </span>}
                        {log.anomaly_reason}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <Link href={`/user/${encodeURIComponent(log.duser)}`} className="font-bold text-slate-800 hover:text-blue-600 transition-colors inline-block relative after:absolute after:bottom-0 after:left-0 after:w-full after:h-px after:bg-blue-600 after:scale-x-0 hover:after:scale-x-100 after:transition-transform after:origin-left text-xs break-all">
                        {log.duser}
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-mono text-[11px] font-semibold text-slate-500 bg-slate-50/80 px-2 py-1 rounded-lg border border-slate-200/60 inline-block break-all">
                        {log.src || "N/A"}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-slate-800 font-bold text-xs">{log.os}</span>
                        <span className="text-[11px] text-slate-500 font-semibold truncate" title={log.browser}>{log.browser}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <div className="w-5 h-5 rounded bg-slate-100 flex items-center justify-center flex-shrink-0">
                          <Server className="w-3 h-3 text-slate-400" />
                        </div>
                        <span className="font-bold text-slate-600 text-xs truncate">{log.site || "N/A"}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex gap-1.5 justify-center items-center">
                        <WiCheckButton email={log.duser} site={log.site || "N/A"} externalStatus={wiStatuses[`${log.duser}__${log.site || "N/A"}`] || wiStatuses[log.duser] as any || null} />

                        <button
                          onClick={async () => {
                            if (!confirm("Confirm approve this device? It will be marked as known.")) return;
                            try {
                              const res = await fetch(`${getApiBaseUrl()}/api/logs/approve`, {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  doc_id: log.raw_data.doc_id,
                                  doc_index: log.raw_data.doc_index,
                                  agent: log.raw_data.agent_string
                                })
                              });
                              if (res.ok) {
                                const params = new URLSearchParams({
                                  only_suspicious: "true",
                                  page: page.toString(),
                                  size: pageSize.toString(),
                                });
                                if (selectedSite) params.append("site", selectedSite);
                                if (debouncedSearch) params.append("search", debouncedSearch);
                                if (selectedReason) params.append("reason", selectedReason);
                                const refreshRes = await fetch(`${getApiBaseUrl()}/api/logs?${params}`);
                                const refreshData = await refreshRes.json();
                                setLogs(refreshData.data || []);
                                setStats(refreshData.stats);
                                setTotalHits(refreshData.total);
                                setTotalPages(refreshData.total_pages || 1);
                              } else {
                                alert("Failed to approve log");
                              }
                            } catch (e) {
                              console.error(e);
                              alert("Error approving log");
                            }
                          }}
                          className="text-emerald-700 hover:bg-emerald-50 transition-all flex items-center gap-1 text-[11px] font-bold border border-emerald-200 px-2 py-1 rounded-lg shadow-sm whitespace-nowrap"
                        >
                          <CheckCircle className="w-3 h-3" /> Approve
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Controls */}
        <div className="p-5 md:px-8 border-t border-slate-100/80 flex flex-col sm:flex-row justify-between items-center gap-4 bg-slate-50/30">
          <div className="text-sm font-semibold text-slate-500">
            Showing <span className="font-extrabold text-slate-800 text-base">{filteredLogs.length}</span> alerts
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-600 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50 hover:text-blue-600 hover:border-slate-300 transition-all shadow-sm active:scale-95"
            >
              <ChevronLeft className="w-4 h-4" /> Prev
            </button>
            <div className="flex items-center gap-1 px-2 text-slate-400">
              <span className="text-sm font-semibold">
                Page <span className="font-extrabold text-slate-800 text-base mx-1.5">{page}</span> of {totalPages || 1}
              </span>
            </div>
            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || totalPages === 0}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-600 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50 hover:text-blue-600 hover:border-slate-300 transition-all shadow-sm active:scale-95"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function WiCheckButton({ email, site, externalStatus }: { email: string; site: string; externalStatus?: null | "loading" | "found" | "not_found" | "expired" | "limit" | "error" }) {
  const [localStatus, setLocalStatus] = useState<null | "loading" | "found" | "not_found" | "expired" | "limit" | "error">(null);
  const status = externalStatus || localStatus;

  const handleCheck = async () => {
    if (status === "loading") return;
    setLocalStatus("loading");
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/whiteintel/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: email }),
      });
      const data = await res.json();
      let resultStatus: any = "not_found";
      if (data.WI_found === true) {
        resultStatus = "found";
      } else if (data.WI_found === "expired") {
        resultStatus = "expired";
      } else if (data.WI_found === "limit") {
        resultStatus = "limit";
      } else if (data.error || data.WI_found === "error" || data.WI_found === undefined) {
        resultStatus = "error";
      }
      setLocalStatus(resultStatus);
      // No need to save — backend auto-saves to server cache
    } catch {
      setLocalStatus("error");
    }
  };

  if (status === null) {
    return (
      <button
        onClick={handleCheck}
        className="text-blue-600 hover:bg-blue-50 transition-all flex items-center gap-1 text-[11px] font-bold border border-blue-200 px-2 py-1 rounded-lg shadow-sm whitespace-nowrap"
        title="Check WhiteIntel status"
      >
        <Search className="w-3 h-3" />  WI Check
      </button>
    );
  }

  if (status === "loading") {
    return (
      <span className="flex items-center gap-1 text-[11px] font-bold text-blue-500 px-2 py-1 border border-blue-200 rounded-lg bg-blue-50 whitespace-nowrap cursor-wait">
        <Loader2 className="w-3 h-3 animate-spin" /> Checking...
      </span>
    );
  }

  if (status === "found") {
    return (
      <button onClick={handleCheck} className="flex items-center gap-1 text-[11px] font-bold text-red-700 px-2 py-1 border border-red-300 rounded-lg bg-red-50 hover:bg-red-100 transition-all whitespace-nowrap shadow-sm" title="Click to recheck">
        <AlertTriangle className="w-3 h-3" /> WI Found
      </button>
    );
  }

  if (status === "expired") {
    return (
      <button onClick={handleCheck} className="flex items-center gap-1 text-[11px] font-bold text-amber-700 px-2 py-1 border border-amber-300 rounded-lg bg-amber-50 hover:bg-amber-100 transition-all whitespace-nowrap shadow-sm" title="Click to recheck">
        <AlertTriangle className="w-3 h-3" /> WI Expired
      </button>
    );
  }

  if (status === "limit") {
    return (
      <button onClick={handleCheck} className="flex items-center gap-1 text-[11px] font-bold text-amber-700 px-2 py-1 border border-amber-300 rounded-lg bg-amber-50 hover:bg-amber-100 transition-all whitespace-nowrap shadow-sm" title="Daily API limit reached. Click to recheck">
        <Clock className="w-3 h-3" /> WI Limit
      </button>
    );
  }

  if (status === "error") {
    return (
      <button
        onClick={handleCheck}
        className="flex items-center gap-1 text-[11px] font-bold text-slate-500 px-2 py-1 border border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100 transition-all whitespace-nowrap"
        title="Retry check"
      >
        <Search className="w-3 h-3" /> Retry
      </button>
    );
  }

  // not_found
  return (
    <button onClick={handleCheck} className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 px-2 py-1 border border-emerald-300 rounded-lg bg-emerald-50 hover:bg-emerald-100 transition-all whitespace-nowrap shadow-sm" title="Click to recheck">
      <CheckCircle className="w-3 h-3" /> WI Safe
    </button>
  );
}

function AlertCard({ title, value, icon, color, bg, border, hoverEffect }: any) {
  return (
    <div className={`relative overflow-hidden bg-white p-7 rounded-3xl border ${border} shadow-sm hover:shadow-lg transition-all duration-300 transform hover:-translate-y-1 ${hoverEffect || ''} group`}>
      <div className="flex items-center gap-5 relative z-10">
        <div className={`w-16 h-16 rounded-[1.25rem] flex items-center justify-center ${bg} ${color} transition-transform duration-300 group-hover:scale-110 shadow-inner`}>
          {React.cloneElement(icon, { size: 30, strokeWidth: 1.5 })}
        </div>
        <div>
          <p className="text-sm font-bold text-slate-500 mb-1 tracking-wide">{title}</p>
          <h3 className="text-4xl font-black text-slate-900 tracking-tight">{value.toLocaleString()}</h3>
        </div>
      </div>
      {/* Decorative subtle background icon */}
      <div className={`absolute -right-4 -bottom-4 opacity-[0.03] transform rotate-12 transition-transform duration-500 group-hover:rotate-0 group-hover:scale-110 pointer-events-none ${color}`}>
        {React.cloneElement(icon, { size: 120, strokeWidth: 1 })}
      </div>
    </div>
  )
}