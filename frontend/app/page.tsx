"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { getApiBaseUrl } from "./lib/api";
import {
  Activity, Shield, AlertTriangle, Users, Smartphone,
  Search, Calendar, ArrowUpDown, ArrowDown, ArrowUp, MapPin,
  ChevronLeft, ChevronRight, X, Loader2, Plus, Trash2, Settings,
  CheckCircle, Clock
} from "lucide-react";
import {
  PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid
} from "recharts";
import { format } from "date-fns";

// Interface matches backend `user_summary`
interface UserSummary {
  duser: string;
  deviceCount: number;
  is_anomaly: boolean;
  anomaly_severity?: string;
  last_active: string | null;
  last_ip: string;
  last_ip_location?: string | null;
  os: string;
  allSites: string[];
  allLocations: string[];
  doc_id: string;
  doc_index: string;
  "@timestamp": string | null; // For compatibility
  src: string;
  browser: string;
}

interface ApiResponse {
  data: UserSummary[];
  total: number;
  page: number;
  size: number;
  total_pages: number;
  stats: {
    active_users: number;
    total_devices: number;
    suspicious: number;
    os_distribution: Record<string, number>;
    top_users: { name: string; fullEmail: string; value: number }[];
    sites: string[];
  }
}

export default function Dashboard() {
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Pagination State
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [totalPages, setTotalPages] = useState(1);
  const [totalUsers, setTotalUsers] = useState(0);
  const [totalDevices, setTotalDevices] = useState(0);
  const [totalSuspicious, setTotalSuspicious] = useState(0);

  // Chart Data State
  const [osDistribution, setOsDistribution] = useState<Record<string, number>>({});
  const [topUsers, setTopUsers] = useState<{ name: string; fullEmail: string; value: number }[]>([]);

  // Sorting and Filtering State
  const [sortBy, setSortBy] = useState<"last_active" | "summary">("last_active");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [selectedSite, setSelectedSite] = useState<string>("");
  const [availableSites, setAvailableSites] = useState<string[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  // Debounce search
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // WI Server Statuses (shared across all browsers)
  const [wiServerStatuses, setWiServerStatuses] = useState<Record<string, string>>({});

  // Site Management State
  const [showSiteModal, setShowSiteModal] = useState(false);
  const [newSiteName, setNewSiteName] = useState("");
  const [newSiteIndex, setNewSiteIndex] = useState("");
  const [newSiteLearningDays, setNewSiteLearningDays] = useState(7);
  const [siteLoading, setSiteLoading] = useState(false);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [managedSites, setManagedSites] = useState<{ name: string; index: string; is_learning?: boolean; learning_remaining_days?: number; learning_days?: number }[]>([]);

  // Fetch WI statuses from server on mount
  useEffect(() => {
    fetch(`${getApiBaseUrl()}/api/whiteintel/statuses`)
      .then(res => res.json())
      .then(data => setWiServerStatuses(data.statuses || {}))
      .catch(err => console.error("Failed to fetch WI statuses:", err));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(1); // Reset to page 1 on search
    }, 500);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const fetchDashboardData = async () => {
      setLoading(true);
      try {
        const queryParams = new URLSearchParams({
          page: page.toString(),
          size: pageSize.toString(),
        });
        if (debouncedSearch) {
          queryParams.append("search", debouncedSearch);
        }

        // Add Sorting and Filtering params
        queryParams.append("sort_by", sortBy);
        queryParams.append("order", sortOrder);
        if (selectedSite && selectedSite !== "All") {
          queryParams.append("site", selectedSite);
        }

        const res = await fetch(`${getApiBaseUrl()}/api/logs?${queryParams}`);
        const data: ApiResponse = await res.json();

        setUsers(data.data || []);
        setTotalPages(data.total_pages);
        setTotalUsers(data.stats?.active_users || data.total);
        setTotalDevices(data.stats?.total_devices || 0);
        setTotalSuspicious(data.stats?.suspicious || 0);

        // Set Global Chart Data
        if (data.stats) {
          setOsDistribution(data.stats.os_distribution || {});
          setTopUsers(data.stats.top_users || []);
          setAvailableSites(data.stats.sites || []);
        }

      } catch (error) {
        console.error("Failed to fetch dashboard data:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchDashboardData();
  }, [page, pageSize, debouncedSearch, sortBy, sortOrder, selectedSite]);

  // --- Site Management Handlers ---
  const fetchSites = async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/sites`);
      const data = await res.json();
      setManagedSites(data.sites || []);
      setAvailableSites((data.sites || []).map((s: any) => s.name));
    } catch (err) {
      console.error("Failed to fetch sites:", err);
    }
  };

  const handleAddSite = async () => {
    if (!newSiteName.trim()) return;
    setSiteLoading(true);
    setSiteError(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/sites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newSiteName.trim(), index: newSiteIndex.trim(), learning_days: newSiteLearningDays }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || "Failed to add site");
      }
      const data = await res.json();
      setManagedSites(data.sites || []);
      setAvailableSites((data.sites || []).map((s: any) => s.name));
      setNewSiteName("");
      setNewSiteIndex("");
      setNewSiteLearningDays(7);
    } catch (err: any) {
      setSiteError(err.message);
    } finally {
      setSiteLoading(false);
    }
  };

  const handleDeleteSite = async (siteName: string) => {
    setSiteLoading(true);
    setSiteError(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/sites/${encodeURIComponent(siteName)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || "Failed to delete site");
      }
      const data = await res.json();
      setManagedSites(data.sites || []);
      setAvailableSites((data.sites || []).map((s: any) => s.name));
      // Reset site filter if the deleted site was selected
      if (selectedSite === siteName) {
        setSelectedSite("");
      }
    } catch (err: any) {
      setSiteError(err.message);
    } finally {
      setSiteLoading(false);
    }
  };

  const openSiteModal = () => {
    setShowSiteModal(true);
    setSiteError(null);
    setNewSiteName("");
    setNewSiteIndex("");
    setNewSiteLearningDays(7);
    fetchSites();
  };

  // --- Charts: Using Global Data from API ---
  const pieData = Object.keys(osDistribution)
    .map(key => ({ name: key, value: osDistribution[key] }))
    .sort((a, b) => b.value - a.value);

  const topUsersData = topUsers;

  const COLORS = ["#3B82F6", "#8B5CF6", "#F59E0B", "#F97316", "#EF4444", "#10B981"];

  if (loading && users.length === 0) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
        <p className="text-slate-500 font-medium animate-pulse">Loading Dashboard...</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50/50 p-6 md:p-8 font-sans text-slate-800 selection:bg-blue-200 relative">
      {/* Decorative Background gradient */}
      <div className="absolute top-0 left-0 w-full h-96 bg-gradient-to-b from-blue-100/40 to-transparent -z-10 pointer-events-none" />

      {/* Site Management Modal */}
      {showSiteModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowSiteModal(false)}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200/60" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-blue-50/80 to-indigo-50/80">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-md shadow-blue-500/20">
                  <MapPin className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-slate-800">Manage Sites</h3>
                  <p className="text-xs text-slate-500 font-medium">{managedSites.length} sites registered</p>
                </div>
              </div>
              <button onClick={() => setShowSiteModal(false)} className="p-2 rounded-xl hover:bg-white/80 text-slate-400 hover:text-slate-600 transition-all">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Add Site Input */}
            <div className="p-5 border-b border-slate-100">
              <div className="flex flex-col gap-2.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Name"
                    className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all font-medium"
                    value={newSiteName}
                    onChange={(e) => setNewSiteName(e.target.value)}
                    disabled={siteLoading}
                  />
                  <input
                    type="text"
                    placeholder="Index (e.g. cybertron-o365*)"
                    className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all font-medium"
                    value={newSiteIndex}
                    onChange={(e) => setNewSiteIndex(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleAddSite()}
                    disabled={siteLoading}
                  />
                </div>
                <div className="flex gap-2 items-center">
                  <label className="text-xs font-bold text-slate-500 whitespace-nowrap">Learning Period:</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    placeholder="0"
                    value={newSiteLearningDays}
                    onChange={(e) => setNewSiteLearningDays(Math.max(0, Number(e.target.value)))}
                    className="w-20 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-center focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all font-medium"
                    disabled={siteLoading}
                  />
                  <span className="text-xs font-semibold text-slate-400">Days</span>
                </div>
                <button
                  onClick={handleAddSite}
                  disabled={!newSiteName.trim() || siteLoading}
                  className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-xl text-sm font-bold hover:shadow-lg hover:shadow-blue-500/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 active:scale-95"
                >
                  {siteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  Add Site
                </button>
              </div>
              {siteError && (
                <p className="text-xs text-red-500 font-semibold mt-2 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> {siteError}
                </p>
              )}
            </div>

            {/* Sites List */}
            <div className="max-h-96 overflow-y-auto p-2">
              {managedSites.length === 0 ? (
                <div className="py-10 text-center">
                  <MapPin className="w-10 h-10 text-slate-200 mx-auto mb-3" />
                  <p className="text-slate-400 font-semibold text-sm">No sites configured</p>
                  <p className="text-slate-300 text-xs mt-1">Add your first site above</p>
                </div>
              ) : (
                managedSites.map((site) => (
                  <div key={site.name} className="flex items-center justify-between px-4 py-3 rounded-xl hover:bg-slate-50 transition-colors group mx-1 my-0.5">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-indigo-50 flex items-center justify-center border border-indigo-100">
                        <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                      </div>
                      <div>
                        <span className="text-sm font-bold text-slate-700 uppercase tracking-wide">{site.name}</span>
                        <div className="flex items-center gap-2 mt-0.5">
                          {site.index && (
                            <p className="text-[11px] text-slate-400 font-mono">{site.index}</p>
                          )}
                          {site.is_learning && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-bold border border-amber-200/60">
                              🎓 Learning ({site.learning_remaining_days}d left)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteSite(site.name)}
                      disabled={siteLoading}
                      className="p-2 rounded-lg text-slate-300 hover:text-red-500 hover:bg-red-50 transition-all opacity-0 group-hover:opacity-100 disabled:opacity-50"
                      title={`Remove ${site.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <header className="mb-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <Link href="/">
            <h1 className="text-3xl font-extrabold flex items-center gap-4 text-slate-900 cursor-pointer hover:text-blue-700 transition-colors tracking-tight">
              <div className="p-2.5 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-2xl shadow-lg shadow-blue-500/30">
                <Shield className="text-white w-7 h-7" />
              </div>
              Cybertron Monitor
            </h1>
          </Link>
          <p className="text-sm text-slate-500 mt-2 font-medium">Overview Dashboard & Security Analytics</p>
        </div>
        <div className="flex gap-3 w-full md:w-auto items-center">
          <div className="relative w-full md:w-80 group">
            {loading && debouncedSearch ? (
              <Loader2 className="absolute left-4 top-3.5 w-5 h-5 text-blue-500 animate-spin" />
            ) : (
              <Search className="absolute left-4 top-3.5 w-5 h-5 text-slate-400 group-focus-within:text-blue-500 transition-colors" />
            )}
            <input
              type="text"
              placeholder="Search user or IP..."
              className="w-full pl-12 pr-10 py-3 bg-white border border-slate-200 rounded-2xl text-sm focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all shadow-sm font-medium"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-3 p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                title="Clear search"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
          {/* Manage Sites Button */}
          <button
            onClick={openSiteModal}
            className="flex items-center gap-2 px-4 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-bold text-slate-600 hover:text-blue-600 hover:border-blue-300 hover:shadow-md hover:shadow-blue-500/10 transition-all shadow-sm active:scale-95 whitespace-nowrap"
            title="Manage Sites"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden sm:inline">Sites</span>
          </button>
        </div>
      </header>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard title="Total Users" value={totalUsers} icon={<Users />} color="text-blue-600" bg="bg-blue-100/60" border="border-blue-100" />
        <StatCard title="Total Devices" value={totalDevices} icon={<Activity />} color="text-indigo-600" bg="bg-indigo-100/60" border="border-indigo-100" />
        <Link href="/suspicious" className="block focus:outline-none focus:ring-4 focus:ring-red-500/20 rounded-3xl group">
          <div className="relative overflow-hidden bg-white p-7 rounded-3xl border border-red-100 shadow-sm hover:shadow-lg transition-all duration-300 transform hover:-translate-y-1 hover:ring-2 hover:ring-red-400">
            <div className="flex items-center gap-5 relative z-10">
              <div className="w-16 h-16 rounded-[1.25rem] flex items-center justify-center bg-red-100/60 text-red-600 transition-transform duration-300 group-hover:scale-110">
                <AlertTriangle size={30} strokeWidth={1.5} />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-500 mb-1">Suspicious Logs</p>
                <h3 className="text-3xl font-extrabold text-slate-900 tracking-tight">{totalSuspicious.toLocaleString()}</h3>
              </div>
            </div>
            <div className="absolute -right-4 -bottom-4 opacity-[0.03] transform rotate-12 transition-transform duration-500 group-hover:rotate-0 group-hover:scale-110 pointer-events-none text-red-600">
              <AlertTriangle size={120} strokeWidth={1.5} />
            </div>
          </div>
        </Link>
        <StatCard title="Page Devices" value={users.reduce((acc, u) => acc + (u.deviceCount || 0), 0)} icon={<Smartphone />} color="text-orange-600" bg="bg-orange-100/60" border="border-orange-100" />
      </div>

      {/* Charts (Visualizing Global Data) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-white p-7 rounded-3xl shadow-sm border border-slate-200/60 hover:shadow-md transition-shadow">
          <h3 className="text-base font-bold text-slate-800 mb-8 flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-slate-400" />
            Device Distribution
          </h3>
          <div className="h-[280px] w-full">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={pieData} innerRadius={80} outerRadius={105} paddingAngle={5} dataKey="value" stroke="none">
                  {pieData.map((entry, index) => <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />)}
                </Pie>
                <Tooltip
                  contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 40px rgba(0,0,0,0.1)' }}
                  itemStyle={{ fontWeight: 600, color: '#334155' }}
                />
                <Legend iconType="circle" formatter={(val) => <span className="text-sm font-semibold text-slate-600 ml-1.5">{val}</span>} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="bg-white p-7 rounded-3xl shadow-sm border border-slate-200/60 hover:shadow-md transition-shadow">
          <h3 className="text-base font-bold text-slate-800 mb-8 flex items-center gap-2">
            <Users className="w-5 h-5 text-slate-400" />
            Top Users Activity
          </h3>
          <div className="h-[280px] w-full">
            <ResponsiveContainer>
              <BarChart data={topUsersData} layout="vertical" margin={{ left: 10, right: 30 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                <XAxis type="number" hide />
                <YAxis dataKey="name" type="category" width={110} tick={{ fontSize: 12, fill: '#64748B', fontWeight: 600 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: '#F8FAFC', radius: 12 }}
                  contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 40px rgba(0,0,0,0.1)' }}
                />
                <Bar dataKey="value" fill="#3B82F6" radius={[0, 8, 8, 0]} barSize={26}>
                  {topUsersData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % 2 === 0 ? 0 : 1]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* User Table */}
      <div className="bg-white rounded-3xl shadow-sm border border-slate-200/60 overflow-hidden flex flex-col">
        <div className="p-6 md:px-8 md:py-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-blue-50/80 flex items-center justify-center">
              <Activity className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-800 text-lg">User Status</h3>
              <p className="text-sm text-slate-500 font-semibold">{totalUsers.toLocaleString()} logs available</p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-sm font-semibold text-slate-500">
            <div className="px-4 py-2 bg-slate-50/80 rounded-xl border border-slate-200/80">
              Page {page} of {totalPages}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="bg-slate-50/50 text-xs uppercase text-slate-400 border-b border-slate-100/80">
                <th className="px-8 py-5 font-bold tracking-widest">Last Active</th>
                <th className="px-5 py-5 font-bold tracking-widest text-center">Status</th>
                <th className="px-5 py-5 font-bold tracking-widest">User</th>
                <th className="px-5 py-5 font-bold tracking-widest cursor-pointer hover:text-blue-600 transition-colors group" onClick={() => {
                  if (sortBy === "summary") {
                    setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                  } else {
                    setSortBy("summary");
                    setSortOrder("desc");
                  }
                }}>
                  <div className="flex items-center gap-1.5">
                    Devices
                    <div className="text-slate-300 group-hover:text-blue-500 transition-colors">
                      {sortBy === "summary" ? (sortOrder === "asc" ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />) : <ArrowUpDown className="w-3.5 h-3.5 opacity-50" />}
                    </div>
                  </div>
                </th>
                <th className="px-5 py-5 font-bold tracking-widest">Platform</th>
                <th className="px-5 py-5 font-bold tracking-widest">Latest IP</th>
                <th className="px-5 py-5 font-bold tracking-widest">
                  <div className="flex items-center gap-2">
                    <select
                      className="ml-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all cursor-pointer shadow-sm hover:border-slate-300"
                      value={selectedSite}
                      onChange={(e) => {
                        setSelectedSite(e.target.value);
                        setPage(1);
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <option value="">All Sites</option>
                      {availableSites.map(site => (
                        <option key={site} value={site}>{site}</option>
                      ))}
                    </select>
                  </div>
                </th>
                <th className="px-5 py-5 font-bold tracking-widest">Location</th>
                <th className="px-5 py-5 font-bold tracking-widest text-center">WI</th>
              </tr>
            </thead>
            <tbody className="text-sm divide-y divide-slate-100/60">
              {loading ? (
                <tr>
                  <td colSpan={9} className="p-20 text-center">
                    <div className="flex flex-col items-center justify-center gap-4">
                      <Loader2 className="w-10 h-10 text-blue-500 animate-spin" />
                      <span className="text-slate-500 font-semibold tracking-wide">Fetching records...</span>
                    </div>
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-20 text-center">
                    <div className="flex flex-col items-center gap-4">
                      <div className="w-20 h-20 rounded-[2rem] bg-slate-100 flex items-center justify-center mb-2">
                        <Search className="w-10 h-10 text-slate-300" />
                      </div>
                      <h4 className="text-slate-800 font-extrabold text-xl">No records found</h4>
                      {debouncedSearch ? (
                        <p className="text-slate-500 max-w-sm font-medium">
                          We couldn't find any data matching "<strong className="text-slate-800">{debouncedSearch}</strong>". Try adjusting your search or filters.
                        </p>
                      ) : (
                        <p className="text-slate-500 font-medium">There are currently no user logs available.</p>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                users.map((user, index) => {
                  let statusBadge;
                  if (user.is_anomaly) {
                    if (user.anomaly_severity === 'critical') {
                      statusBadge = (
                        <span className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-bold bg-red-100/80 text-red-700 border border-red-200/60 w-full max-w-[120px]">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                          </span>
                          Critical
                        </span>
                      );
                    } else {
                      statusBadge = (
                        <span className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-bold bg-orange-100/80 text-orange-700 border border-orange-200/60 w-full max-w-[120px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span>
                          Suspicious
                        </span>
                      );
                    }
                  } else {
                    statusBadge = (
                      <span className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-bold bg-emerald-100/80 text-emerald-700 border border-emerald-200/60 w-full max-w-[120px]">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                        Clean
                      </span>
                    );
                  }

                  return (
                    <tr key={index} className="hover:bg-slate-50/60 transition-colors group">
                      <td className="px-8 py-5 text-slate-500 font-semibold">
                        {user.last_active ? (
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center group-hover:bg-white transition-colors">
                              <Calendar className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-500 transition-colors" />
                            </div>
                            {format(new Date(user.last_active), "dd MMM, HH:mm")}
                          </div>
                        ) : "-"}
                      </td>
                      <td className="px-5 py-5 text-center">
                        {statusBadge}
                      </td>
                      <td className="px-5 py-5">
                        <Link href={`/user/${encodeURIComponent(user.duser)}`} className="font-bold text-slate-800 hover:text-blue-600 transition-colors inline-block relative after:absolute after:bottom-0 after:left-0 after:w-full after:h-px after:bg-blue-600 after:scale-x-0 hover:after:scale-x-100 after:transition-transform after:origin-left">
                          {user.duser}
                        </Link>
                      </td>
                      <td className="px-5 py-5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 font-bold border border-slate-200/60 group-hover:border-blue-200 group-hover:bg-blue-50 transition-colors">
                            {user.deviceCount}
                          </div>
                          <span className="text-slate-400 text-xs font-bold uppercase tracking-wider">Active</span>
                        </div>
                      </td>
                      <td className="px-5 py-5">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-50 text-slate-600 text-xs font-bold border border-slate-200/60 shadow-sm">
                          {user.os}
                        </span>
                      </td>
                      <td className="px-5 py-5">
                        <div className="flex flex-col gap-1">
                          <div className="font-mono text-xs font-semibold text-slate-500 bg-slate-50/80 px-2.5 py-1.5 rounded-lg border border-slate-200/60 inline-block truncate max-w-[140px]" title={user.last_ip}>
                            {user.last_ip}
                          </div>
                          {user.last_ip_location && (
                            <div className="flex items-center gap-1 text-[10px] font-bold text-indigo-600/80 pl-0.5" title={user.last_ip_location}>
                              <MapPin className="w-2.5 h-2.5 flex-shrink-0" />
                              <span className="truncate max-w-[130px]">{user.last_ip_location}</span>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-5">
                        {user.allSites && user.allSites.length > 0 ? (
                          <div className="flex gap-1.5 flex-wrap max-w-[180px]">
                            {user.allSites.map((site, i) => (
                              <span key={i} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-indigo-100 bg-indigo-50/50 text-[11px] font-bold text-indigo-700 uppercase tracking-wide">
                                <MapPin className="w-2.5 h-2.5" />
                                {site}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-300 font-bold">-</span>
                        )}
                      </td>
                      <td className="px-5 py-5">
                        {user.allLocations && user.allLocations.length > 0 ? (
                          <div className="flex flex-col gap-1.5 text-xs text-slate-600 font-bold">
                            {user.allLocations.slice(0, 2).map((loc, i) => (
                              <span key={i} className="truncate max-w-[160px] flex items-center gap-1.5" title={loc}>
                                <div className="w-1.5 h-1.5 rounded-full bg-slate-200"></div>
                                {loc}
                              </span>
                            ))}
                            {user.allLocations.length > 2 && <span className="text-slate-400 text-[10px] uppercase pl-3">+{user.allLocations.length - 2} more</span>}
                          </div>
                        ) : (
                          <span className="text-slate-300 font-bold pl-3">-</span>
                        )}
                      </td>
                      <td className="px-5 py-5 text-center">
                        <WiCheckButton email={user.duser} initialStatus={wiServerStatuses[user.duser] as any || null} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        <div className="p-5 md:px-8 border-t border-slate-100/80 flex flex-col sm:flex-row justify-between items-center gap-4 bg-slate-50/30">
          <div className="text-sm font-semibold text-slate-500">
            Showing <span className="font-extrabold text-slate-800 text-base">{users.length}</span> entries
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
              disabled={page === totalPages || totalPages === 0}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-600 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-slate-50 hover:text-blue-600 hover:border-slate-300 transition-all shadow-sm active:scale-95"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div >
  );
}

function StatCard({ title, value, icon, color, bg, border, hoverEffect }: any) {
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

function WiCheckButton({ email, initialStatus }: { email: string; initialStatus?: null | "loading" | "found" | "not_found" | "expired" | "limit" | "error" }) {
  const [localStatus, setLocalStatus] = useState<null | "loading" | "found" | "not_found" | "expired" | "limit" | "error">(initialStatus || null);

  // Sync with server-provided initialStatus when it arrives
  useEffect(() => {
    if (initialStatus && !localStatus) {
      setLocalStatus(initialStatus);
    }
  }, [initialStatus]);

  const handleCheck = async () => {
    if (localStatus === "loading") return;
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

  if (localStatus === null) {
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

  if (localStatus === "loading") {
    return (
      <span className="flex items-center gap-1 text-[11px] font-bold text-blue-500 px-2 py-1 border border-blue-200 rounded-lg bg-blue-50 whitespace-nowrap cursor-wait">
        <Loader2 className="w-3 h-3 animate-spin" /> Checking...
      </span>
    );
  }

  if (localStatus === "found") {
    return (
      <button onClick={handleCheck} className="flex items-center gap-1 text-[11px] font-bold text-red-700 px-2 py-1 border border-red-300 rounded-lg bg-red-50 hover:bg-red-100 transition-all whitespace-nowrap shadow-sm" title="Click to recheck">
        <AlertTriangle className="w-3 h-3" /> WI Found
      </button>
    );
  }

  if (localStatus === "expired") {
    return (
      <button onClick={handleCheck} className="flex items-center gap-1 text-[11px] font-bold text-amber-700 px-2 py-1 border border-amber-300 rounded-lg bg-amber-50 hover:bg-amber-100 transition-all whitespace-nowrap shadow-sm" title="Click to recheck">
        <AlertTriangle className="w-3 h-3" /> WI Expired
      </button>
    );
  }

  if (localStatus === "limit") {
    return (
      <button onClick={handleCheck} className="flex items-center gap-1 text-[11px] font-bold text-amber-700 px-2 py-1 border border-amber-300 rounded-lg bg-amber-50 hover:bg-amber-100 transition-all whitespace-nowrap shadow-sm" title="Daily API limit reached. Click to recheck">
        <Clock className="w-3 h-3" /> WI Limit
      </button>
    );
  }

  if (localStatus === "error") {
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