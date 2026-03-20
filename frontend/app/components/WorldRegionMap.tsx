"use client";
import React, { useMemo, useState } from "react";

// ── Country → Region mapping ──
const COUNTRY_TO_REGION: Record<string, string> = {
    // South-Eastern Asia
    "Thailand": "SE Asia", "TH": "SE Asia", "Vietnam": "SE Asia", "VN": "SE Asia",
    "Singapore": "SE Asia", "SG": "SE Asia", "Malaysia": "SE Asia", "MY": "SE Asia",
    "Indonesia": "SE Asia", "ID": "SE Asia", "Philippines": "SE Asia", "PH": "SE Asia",
    "Myanmar": "SE Asia", "MM": "SE Asia", "Cambodia": "SE Asia", "KH": "SE Asia",
    "Laos": "SE Asia", "LA": "SE Asia", "Brunei": "SE Asia", "BN": "SE Asia",
    "Timor-Leste": "SE Asia", "TL": "SE Asia",
    // Eastern Asia
    "China": "E Asia", "CN": "E Asia", "Japan": "E Asia", "JP": "E Asia",
    "South Korea": "E Asia", "KR": "E Asia", "Taiwan": "E Asia", "TW": "E Asia",
    "Hong Kong": "E Asia", "HK": "E Asia", "Mongolia": "E Asia", "MN": "E Asia",
    // Southern Asia
    "India": "S Asia", "IN": "S Asia", "Pakistan": "S Asia", "PK": "S Asia",
    "Bangladesh": "S Asia", "BD": "S Asia", "Sri Lanka": "S Asia", "LK": "S Asia",
    "Nepal": "S Asia", "NP": "S Asia", "Afghanistan": "S Asia", "AF": "S Asia",
    // Central Asia
    "Kazakhstan": "C Asia", "KZ": "C Asia", "Uzbekistan": "C Asia", "UZ": "C Asia",
    "Turkmenistan": "C Asia", "TM": "C Asia", "Kyrgyzstan": "C Asia", "KG": "C Asia",
    // Western Asia / Middle East
    "United Arab Emirates": "Middle East", "AE": "Middle East",
    "Saudi Arabia": "Middle East", "SA": "Middle East",
    "Israel": "Middle East", "IL": "Middle East",
    "Turkey": "Middle East", "TR": "Middle East",
    "Iran": "Middle East", "IR": "Middle East",
    "Iraq": "Middle East", "IQ": "Middle East",
    "Qatar": "Middle East", "QA": "Middle East",
    "Kuwait": "Middle East", "KW": "Middle East",
    "Jordan": "Middle East", "JO": "Middle East",
    "Lebanon": "Middle East", "LB": "Middle East",
    // Northern America
    "United States": "N America", "US": "N America",
    "Canada": "N America", "CA": "N America",
    // Central America & Caribbean
    "Mexico": "C America", "MX": "C America",
    "Guatemala": "C America", "GT": "C America",
    "Cuba": "C America", "CU": "C America",
    // South America
    "Brazil": "S America", "BR": "S America",
    "Argentina": "S America", "AR": "S America",
    "Colombia": "S America", "CO": "S America",
    "Chile": "S America", "CL": "S America",
    "Peru": "S America", "PE": "S America",
    // Western Europe
    "France": "W Europe", "FR": "W Europe",
    "Germany": "W Europe", "DE": "W Europe",
    "Netherlands": "W Europe", "NL": "W Europe",
    "Belgium": "W Europe", "BE": "W Europe",
    "Switzerland": "W Europe", "CH": "W Europe",
    "Austria": "W Europe", "AT": "W Europe",
    "Luxembourg": "W Europe", "LU": "W Europe",
    // Northern Europe
    "United Kingdom": "N Europe", "GB": "N Europe",
    "Sweden": "N Europe", "SE_C": "N Europe",
    "Norway": "N Europe", "NO": "N Europe",
    "Denmark": "N Europe", "DK": "N Europe",
    "Finland": "N Europe", "FI": "N Europe",
    "Ireland": "N Europe", "IE": "N Europe",
    "Iceland": "N Europe", "IS": "N Europe",
    // Southern Europe
    "Italy": "S Europe", "IT": "S Europe",
    "Spain": "S Europe", "ES": "S Europe",
    "Portugal": "S Europe", "PT": "S Europe",
    "Greece": "S Europe", "GR": "S Europe",
    "Croatia": "S Europe", "HR": "S Europe",
    // Eastern Europe
    "Russia": "E Europe", "RU": "E Europe",
    "Poland": "E Europe", "PL": "E Europe",
    "Ukraine": "E Europe", "UA": "E Europe",
    "Romania": "E Europe", "RO": "E Europe",
    "Czech Republic": "E Europe", "CZ": "E Europe",
    "Hungary": "E Europe", "HU": "E Europe",
    "Bulgaria": "E Europe", "BG": "E Europe",
    // Africa
    "South Africa": "Africa", "ZA": "Africa",
    "Nigeria": "Africa", "NG": "Africa",
    "Kenya": "Africa", "KE": "Africa",
    "Egypt": "Africa", "EG": "Africa",
    "Morocco": "Africa", "MA": "Africa",
    "Ghana": "Africa", "GH": "Africa",
    "Ethiopia": "Africa", "ET": "Africa",
    "Tanzania": "Africa", "TZ": "Africa",
    // Oceania
    "Australia": "Oceania", "AU": "Oceania",
    "New Zealand": "Oceania", "NZ": "Oceania",
};

function getRegion(country: string): string {
    return COUNTRY_TO_REGION[country] || "Other";
}

// ── Region center positions mapped to world.svg viewBox (2000 x 857) ──
const REGION_CENTERS: Record<string, { x: number; y: number }> = {
    "N America": { x: 450, y: 250 },
    "C America": { x: 470, y: 380 },
    "S America": { x: 640, y: 580 },
    "N Europe": { x: 985, y: 130 },
    "W Europe": { x: 1020, y: 200 },
    "S Europe": { x: 1050, y: 255 },
    "E Europe": { x: 1170, y: 180 },
    "Africa": { x: 1100, y: 480 },
    "Middle East": { x: 1250, y: 300 },
    "C Asia": { x: 1370, y: 225 },
    "S Asia": { x: 1430, y: 340 },
    "E Asia": { x: 1600, y: 260 },
    "SE Asia": { x: 1600, y: 440 },
    "Oceania": { x: 1780, y: 650 },
};

// ── Gradient color palette ──
const REGION_PALETTE: Record<string, { from: string; to: string; text: string }> = {
    "N America": { from: "#3B82F6", to: "#2563EB", text: "#1D4ED8" },
    "C America": { from: "#8B5CF6", to: "#7C3AED", text: "#6D28D9" },
    "S America": { from: "#F59E0B", to: "#D97706", text: "#B45309" },
    "N Europe": { from: "#10B981", to: "#059669", text: "#047857" },
    "W Europe": { from: "#06B6D4", to: "#0891B2", text: "#0E7490" },
    "S Europe": { from: "#EC4899", to: "#DB2777", text: "#BE185D" },
    "E Europe": { from: "#A78BFA", to: "#8B5CF6", text: "#7C3AED" },
    "Africa": { from: "#F97316", to: "#EA580C", text: "#C2410C" },
    "Middle East": { from: "#E11D48", to: "#BE123C", text: "#9F1239" },
    "C Asia": { from: "#84CC16", to: "#65A30D", text: "#4D7C0F" },
    "S Asia": { from: "#FB923C", to: "#F97316", text: "#EA580C" },
    "E Asia": { from: "#22C55E", to: "#16A34A", text: "#15803D" },
    "SE Asia": { from: "#F43F5E", to: "#E11D48", text: "#BE123C" },
    "Oceania": { from: "#0EA5E9", to: "#0284C7", text: "#0369A1" },
};

interface WorldRegionMapProps {
    logs: Array<{ geo_country?: string; geo_city?: string }>;
}

export default function WorldRegionMap({ logs }: WorldRegionMapProps) {
    const [hovered, setHovered] = useState<string | null>(null);

    const regionStats = useMemo(() => {
        const stats: Record<string, { count: number; countries: Set<string> }> = {};
        logs.forEach(log => {
            const country = log.geo_country || "";
            if (!country) return;
            const region = getRegion(country);
            if (region === "Other") return;
            if (!stats[region]) stats[region] = { count: 0, countries: new Set() };
            stats[region].count += 1;
            stats[region].countries.add(country);
        });
        return stats;
    }, [logs]);

    const totalLogins = Object.values(regionStats).reduce((s, r) => s + r.count, 0);
    const activeRegions = Object.keys(regionStats);
    const maxCount = Math.max(...Object.values(regionStats).map(r => r.count), 1);

    if (activeRegions.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-10 text-gray-400">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                </svg>
                <p className="mt-3 text-sm font-medium">No location data available</p>
            </div>
        );
    }

    return (
        <div>
            {/* SVG Map using world.svg as background */}
            <div className="relative bg-gradient-to-br from-slate-50 to-blue-50/50 rounded-xl border border-gray-100 p-3 overflow-hidden">
                <svg viewBox="0 0 2000 857" className="w-full h-auto" style={{ minHeight: 180 }}>
                    <defs>
                        {/* Gradients for each region */}
                        {Object.entries(REGION_PALETTE).map(([region, { from, to }]) => (
                            <linearGradient key={region} id={`grad-${region.replace(/\s/g, "")}`} x1="0%" y1="0%" x2="100%" y2="100%">
                                <stop offset="0%" stopColor={from} />
                                <stop offset="100%" stopColor={to} />
                            </linearGradient>
                        ))}
                        {/* Glow filter */}
                        <filter id="glow">
                            <feGaussianBlur stdDeviation="3" result="blur" />
                            <feMerge>
                                <feMergeNode in="blur" />
                                <feMergeNode in="SourceGraphic" />
                            </feMerge>
                        </filter>
                        {/* Shadow filter */}
                        <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
                            <feDropShadow dx="0" dy="2" stdDeviation="4" floodOpacity="0.2" />
                        </filter>
                    </defs>

                    {/* World map image as background */}
                    <image
                        href="/world.svg"
                        x="0"
                        y="0"
                        width="2000"
                        height="857"
                        opacity="0.35"
                        style={{ pointerEvents: "none" }}
                    />

                    {/* Region markers */}
                    {Object.entries(REGION_CENTERS).map(([region, { x, y }]) => {
                        const isActive = activeRegions.includes(region);
                        const stat = regionStats[region];
                        const palette = REGION_PALETTE[region];
                        const isHovered = hovered === region;
                        const bubbleR = isActive ? Math.max(18, Math.min(36, 18 + (stat!.count / maxCount) * 18)) : 0;

                        if (!isActive) return null;

                        return (
                            <g
                                key={region}
                                onMouseEnter={() => setHovered(region)}
                                onMouseLeave={() => setHovered(null)}
                                style={{ cursor: "pointer" }}
                            >
                                {/* Pulse ring for hover */}
                                {isHovered && (
                                    <circle
                                        cx={x} cy={y} r={bubbleR + 8}
                                        fill="none"
                                        stroke={palette?.from || "#3B82F6"}
                                        strokeWidth="2"
                                        opacity={0.4}
                                        className="animate-ping"
                                        style={{ transformOrigin: `${x}px ${y}px` }}
                                    />
                                )}

                                {/* Outer glow circle */}
                                <circle
                                    cx={x} cy={y} r={bubbleR + 4}
                                    fill={palette?.from || "#3B82F6"}
                                    opacity={isHovered ? 0.25 : 0.15}
                                    filter={isHovered ? "url(#glow)" : undefined}
                                    style={{ transition: "all 0.3s ease" }}
                                />

                                {/* Main bubble */}
                                <circle
                                    cx={x} cy={y} r={bubbleR}
                                    fill="white"
                                    stroke={palette?.from || "#3B82F6"}
                                    strokeWidth="3"
                                    opacity={isHovered ? 1 : 0.92}
                                    filter={isHovered ? "url(#shadow)" : undefined}
                                    style={{ transition: "all 0.3s ease" }}
                                />

                                {/* Count text */}
                                <text
                                    x={x} y={y + 1}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fontSize={bubbleR > 26 ? "18" : "14"}
                                    fontWeight="bold"
                                    fill={palette?.text || "#1E40AF"}
                                    style={{ pointerEvents: "none" }}
                                >
                                    {stat!.count}
                                </text>

                                {/* Hover tooltip */}
                                {isHovered && (
                                    <g style={{ pointerEvents: "none" }}>
                                        <rect
                                            x={x - 100} y={y - bubbleR - 52}
                                            width="200" height="40"
                                            rx="10"
                                            fill="#1E293B" fillOpacity="0.94"
                                        />
                                        <text
                                            x={x} y={y - bubbleR - 32}
                                            textAnchor="middle"
                                            dominantBaseline="central"
                                            fontSize="16"
                                            fontWeight="600"
                                            fill="#fff"
                                            letterSpacing="0.5"
                                        >
                                            {region} · {stat!.count} logins
                                        </text>
                                        {/* Arrow */}
                                        <polygon
                                            points={`${x - 8},${y - bubbleR - 12} ${x + 8},${y - bubbleR - 12} ${x},${y - bubbleR - 2}`}
                                            fill="#1E293B" fillOpacity="0.94"
                                        />
                                    </g>
                                )}
                            </g>
                        );
                    })}
                </svg>
            </div>

            {/* Legend with stats */}
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
                {activeRegions
                    .sort((a, b) => (regionStats[b]?.count || 0) - (regionStats[a]?.count || 0))
                    .map(region => {
                        const stat = regionStats[region];
                        const palette = REGION_PALETTE[region];
                        const pct = totalLogins > 0 ? Math.round((stat.count / totalLogins) * 100) : 0;
                        return (
                            <div
                                key={region}
                                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-all duration-200 ${hovered === region
                                    ? "bg-blue-50 ring-1 ring-blue-200 shadow-sm"
                                    : "hover:bg-gray-50"
                                    }`}
                                onMouseEnter={() => setHovered(region)}
                                onMouseLeave={() => setHovered(null)}
                            >
                                <span
                                    className="w-3 h-3 rounded-full flex-shrink-0 shadow-sm"
                                    style={{ background: `linear-gradient(135deg, ${palette?.from}, ${palette?.to})` }}
                                />
                                <span className="font-medium text-gray-700 truncate">{region}</span>
                                <span className="ml-auto text-gray-400 tabular-nums">{stat.count}</span>
                                <span className="text-[10px] text-gray-300">({pct}%)</span>
                            </div>
                        );
                    })}
            </div>
        </div>
    );
}
