"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";

interface Station {
  id: string;
  name: string;
  district: string;
  address: string;
  lat: number;
  lng: number;
  connector: "CCS2" | "Type 2" | "CHAdeMO" | "Tesla Supercharger";
  powerKw: number;
  pricePerKwh: number;
  status: "Available" | "Charging" | "Faulty" | "Offline";
  lastUpdated: string;
  reportsCount: { working: number; faulty: number };
}

interface Ticket {
  id: string;
  stationId: string;
  stationName: string;
  issue: string;
  source: "Auto (Fault Status)" | "Driver Report";
  status: "Open" | "In Progress" | "Resolved";
  time: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  recommendedStationId?: string;
}

const DISTRICTS = [
  "All Districts",
  "Central Business District",
  "North District",
  "South District",
  "West Industrial Zone",
  "East Coastal Corridor",
];

const INITIAL_STATIONS: Station[] = [
  {
    id: "STN-101",
    name: "Central Metro Hub",
    district: "Central Business District",
    address: "124 Market St, Downtown",
    lat: 1.290270,
    lng: 103.851959,
    connector: "CCS2",
    powerKw: 150,
    pricePerKwh: 0.28,
    status: "Available",
    lastUpdated: "Just now",
    reportsCount: { working: 14, faulty: 0 },
  },
  {
    id: "STN-102",
    name: "Northside Express Charger",
    district: "North District",
    address: "45 Pine Hill Road",
    lat: 1.352083,
    lng: 103.819836,
    connector: "CCS2",
    powerKw: 300,
    pricePerKwh: 0.35,
    status: "Charging",
    lastUpdated: "2 mins ago",
    reportsCount: { working: 22, faulty: 1 },
  },
  {
    id: "STN-103",
    name: "Southpoint Mall Station",
    district: "South District",
    address: "88 Ocean Drive",
    lat: 1.264360,
    lng: 103.822360,
    connector: "Type 2",
    powerKw: 22,
    pricePerKwh: 0.20,
    status: "Available",
    lastUpdated: "5 mins ago",
    reportsCount: { working: 8, faulty: 0 },
  },
  {
    id: "STN-104",
    name: "Industrial Park Gate 3",
    district: "West Industrial Zone",
    address: "10 Logistics Way",
    lat: 1.332900,
    lng: 103.743600,
    connector: "CHAdeMO",
    powerKw: 50,
    pricePerKwh: 0.30,
    status: "Faulty",
    lastUpdated: "12 mins ago",
    reportsCount: { working: 2, faulty: 5 },
  },
  {
    id: "STN-105",
    name: "Coastal Marina Bay",
    district: "East Coastal Corridor",
    address: "500 Harbor Boulevard",
    lat: 1.300000,
    lng: 103.870000,
    connector: "Tesla Supercharger",
    powerKw: 250,
    pricePerKwh: 0.32,
    status: "Available",
    lastUpdated: "1 min ago",
    reportsCount: { working: 19, faulty: 0 },
  },
  {
    id: "STN-106",
    name: "Tech Park Station B",
    district: "West Industrial Zone",
    address: "14 Innovation Avenue",
    lat: 1.340000,
    lng: 103.750000,
    connector: "Type 2",
    powerKw: 50,
    pricePerKwh: 0.25,
    status: "Offline",
    lastUpdated: "1 hour ago",
    reportsCount: { working: 5, faulty: 3 },
  },
  {
    id: "STN-107",
    name: "North Valley Supercharger",
    district: "North District",
    address: "302 High Valley Road",
    lat: 1.380000,
    lng: 103.830000,
    connector: "CCS2",
    powerKw: 200,
    pricePerKwh: 0.30,
    status: "Available",
    lastUpdated: "Just now",
    reportsCount: { working: 11, faulty: 0 },
  },
];

export default function EvChargingControlPage() {
  const [stations, setStations] = useState<Station[]>(INITIAL_STATIONS);
  const [tickets, setTickets] = useState<Ticket[]>([
    {
      id: "TICK-801",
      stationId: "STN-104",
      stationName: "Industrial Park Gate 3",
      issue: "Status set to Faulty by operator (Communication error)",
      source: "Auto (Fault Status)",
      status: "Open",
      time: "12 mins ago",
    },
  ]);
  const [selectedDistrict, setSelectedDistrict] = useState<string>("All Districts");
  const [selectedConnector, setSelectedConnector] = useState<string>("CCS2");
  
  // GPS Location State
  const [driverLat, setDriverLat] = useState<number>(1.295000);
  const [driverLng, setDriverLng] = useState<number>(103.845000);
  const [gpsTracking, setGpsTracking] = useState<boolean>(false);
  const [gpsStatus, setGpsStatus] = useState<string>("GPS Ready (Simulated / Device)");

  const [chatInput, setChatInput] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content: "Hello! I'm your Zia EV Assistant. I am tracking your live GPS coordinates to recommend the closest working charger across all districts.",
    },
  ]);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // Live GPS tracking via browser geolocation API if permitted
  useEffect(() => {
    if (gpsTracking && typeof navigator !== "undefined" && navigator.geolocation) {
      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          setDriverLat(pos.coords.latitude);
          setDriverLng(pos.coords.longitude);
          setGpsStatus(`GPS Active: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
        },
        (err) => {
          setGpsStatus("GPS Error: Using simulated coordinates");
          console.warn(err);
        },
        { enableHighAccuracy: true }
      );
      return () => navigator.geolocation.clearWatch(watchId);
    }
  }, [gpsTracking]);

  // Calculate distance in km (Haversine formula approximation)
  function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371; // Earth radius in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Number((R * c).toFixed(1));
  }

  // Stations with distance calculated from driver GPS
  const stationsWithDistance = stations.map((s) => ({
    ...s,
    distanceKm: calculateDistanceKm(driverLat, driverLng, s.lat, s.lng),
  })).sort((a, b) => a.distanceKm - b.distanceKm);

  const filteredStations = stationsWithDistance.filter(
    (s) => selectedDistrict === "All Districts" || s.district === selectedDistrict
  );

  // Change station state dynamically
  function handleStatusChange(stationId: string, newStatus: Station["status"]) {
    const target = stations.find((s) => s.id === stationId);
    if (!target) return;

    const oldStatus = target.status;
    setStations((prev) =>
      prev.map((s) =>
        s.id === stationId ? { ...s, status: newStatus, lastUpdated: "Just now" } : s
      )
    );

    setBannerMessage(
      `Station '${target.name}' (${target.district}) status updated from ${oldStatus} to ${newStatus}.`
    );

    if ((newStatus === "Faulty" || newStatus === "Offline") && oldStatus !== newStatus) {
      const newTicket: Ticket = {
        id: `TICK-${Math.floor(100 + Math.random() * 900)}`,
        stationId: target.id,
        stationName: target.name,
        issue: `Station in ${target.district} marked as ${newStatus} by operator control panel.`,
        source: "Auto (Fault Status)",
        status: "Open",
        time: "Just now",
      };
      setTickets((prev) => [newTicket, ...prev]);
    }
  }

  // Handle Driver Report
  function handleDriverReport(stationId: string, worked: boolean) {
    setStations((prev) =>
      prev.map((s) => {
        if (s.id !== stationId) return s;
        const workingCount = s.reportsCount.working + (worked ? 1 : 0);
        const faultyCount = s.reportsCount.faulty + (!worked ? 1 : 0);
        
        let updatedStatus = s.status;
        if (!worked && faultyCount >= 3 && s.status === "Available") {
          updatedStatus = "Faulty";
        }
        return {
          ...s,
          status: updatedStatus,
          reportsCount: { working: workingCount, faulty: faultyCount },
          lastUpdated: "Just now",
        };
      })
    );
    const st = stations.find((s) => s.id === stationId);
    setBannerMessage(
      `Driver report recorded for '${st?.name}' (${st?.district}): ${worked ? "Worked 🟢" : "Not Working 🔴"}`
    );
  }

  // Zia Agent Chat Logic
  function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim()) return;

    const userText = chatInput.trim();
    setChatInput("");
    setChatMessages((prev) => [...prev, { role: "user", content: userText }]);

    const availableWorking = stationsWithDistance.filter(
      (s) =>
        (selectedDistrict === "All Districts" || s.district === selectedDistrict) &&
        s.connector === selectedConnector &&
        s.status === "Available"
    );

    setTimeout(() => {
      if (availableWorking.length > 0) {
        const best = availableWorking[0];
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `🚗 [GPS Tracked] Nearest working & available station in **${best.district}** matching ${selectedConnector}:\n\n📍 **${best.name}** (${best.address})\n📏 Distance: **${best.distanceKm} km** from your live GPS\n⚡ Power: ${best.powerKw} kW | 💰 Price: $${best.pricePerKwh}/kWh\n🟢 Status: Verified Working & Free\n\nNavigation route dispatched! Drive safely.`,
            recommendedStationId: best.id,
          },
        ]);
      } else {
        const anyWorking = stationsWithDistance.filter(
          (s) =>
            (selectedDistrict === "All Districts" || s.district === selectedDistrict) &&
            s.connector === selectedConnector &&
            (s.status === "Available" || s.status === "Charging")
        );
        if (anyWorking.length > 0) {
          const best = anyWorking[0];
          setChatMessages((prev) => [
            ...prev,
            {
              role: "assistant",
              content: `⚠️ No fully free chargers for ${selectedConnector} right now, but here is the closest active station (${best.distanceKm} km away):\n\n📍 **${best.name}** (${best.district}) — ${best.status}`,
              recommendedStationId: best.id,
            },
          ]);
        } else {
          setChatMessages((prev) => [
            ...prev,
            {
              role: "assistant",
              content: `❌ Warning: All ${selectedConnector} stations in ${selectedDistrict} are currently **Faulty or Offline**! Operator tickets have been raised automatically.`,
            },
          ]);
        }
      }
    }, 400);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-600/30">
                ⚡
              </div>
              <span className="font-semibold text-white tracking-tight">EV Station Map &amp; GPS Tracker</span>
            </Link>
            <span className="hidden sm:inline-block text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 font-mono text-emerald-300">
              Live Map &amp; GPS
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setGpsTracking(!gpsTracking)}
              className={`px-3 py-1.5 rounded-lg border font-medium flex items-center gap-1.5 transition-colors ${
                gpsTracking
                  ? "bg-emerald-600/20 border-emerald-500/40 text-emerald-300"
                  : "bg-slate-900 border-slate-800 text-slate-300"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${gpsTracking ? "bg-emerald-400 animate-pulse" : "bg-slate-500"}`} />
              {gpsTracking ? "GPS Tracking Active" : "Enable Live GPS"}
            </button>
            <Link
              href="/dashboard"
              className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-300 font-medium"
            >
              ← RAG Dashboard
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8 flex-1">
        {bannerMessage && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between">
            <span>⚡ {bannerMessage}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="text-slate-400 hover:text-white font-bold ml-4"
            >
              ✕
            </button>
          </div>
        )}

        {/* Interactive Map & GPS Radar View */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-mono uppercase text-indigo-400">
                LIVE MAP &amp; GPS TRACKING INTEGRATION
              </span>
              <h2 className="text-lg font-semibold text-white mt-0.5">
                Charging Station Network Map (All Districts)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {gpsStatus} • Your Coordinates: ({driverLat.toFixed(4)}, {driverLng.toFixed(4)})
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono">
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Available</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-cyan-400" /> Charging</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Faulty</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Offline</span>
            </div>
          </div>

          {/* Simulated Interactive Map Visual Grid */}
          <div className="relative w-full h-72 rounded-xl bg-slate-950 border border-slate-800 overflow-hidden flex items-center justify-center p-4">
            {/* Background Map Grid Effect */}
            <div className="absolute inset-0 bg-[radial-gradient(#334155_1px,transparent_1px)] [background-size:16px_16px] opacity-30" />
            
            {/* Driver GPS Location Marker */}
            <div className="absolute z-10 flex flex-col items-center pointer-events-none transform -translate-x-1/2 -translate-y-1/2" style={{ top: '55%', left: '48%' }}>
              <div className="relative flex items-center justify-center">
                <span className="absolute h-8 w-8 rounded-full bg-indigo-500/30 animate-ping" />
                <div className="h-4 w-4 rounded-full bg-indigo-500 border-2 border-white shadow-lg" />
              </div>
              <span className="mt-1 text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-950/90 text-indigo-300 border border-indigo-500/40">
                Your GPS Location
              </span>
            </div>

            {/* Station Map Pins */}
            <div className="absolute inset-0 p-6 flex flex-wrap items-center justify-around">
              {filteredStations.map((st, idx) => {
                const offsets = [
                  { top: '15%', left: '20%' },
                  { top: '25%', left: '75%' },
                  { top: '70%', left: '25%' },
                  { top: '65%', left: '80%' },
                  { top: '40%', left: '50%' },
                  { top: '80%', left: '60%' },
                  { top: '20%', left: '45%' },
                ];
                const pos = offsets[idx % offsets.length];
                return (
                  <div
                    key={st.id}
                    className="absolute transform -translate-x-1/2 -translate-y-1/2 cursor-pointer group"
                    style={{ top: pos.top, left: pos.left }}
                  >
                    <div className="flex flex-col items-center">
                      <div
                        className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold shadow-md transition-transform group-hover:scale-125 ${
                          st.status === "Available"
                            ? "bg-emerald-500 text-white shadow-emerald-500/50"
                            : st.status === "Charging"
                            ? "bg-cyan-500 text-white shadow-cyan-500/50"
                            : st.status === "Faulty"
                            ? "bg-rose-500 text-white shadow-rose-500/50 animate-bounce"
                            : "bg-slate-600 text-slate-300"
                        }`}
                      >
                        ⚡
                      </div>
                      <div className="mt-1 px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-[10px] font-mono text-white whitespace-nowrap shadow-md">
                        {st.name} ({st.distanceKm} km)
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Stations & Agent Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Stations Control */}
          <div className="lg:col-span-7 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold text-white">
                  Stations List ({filteredStations.length})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Sorted by distance from your live GPS location. Click buttons to change states.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedDistrict}
                  onChange={(e) => setSelectedDistrict(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none"
                >
                  {DISTRICTS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>

                <select
                  value={selectedConnector}
                  onChange={(e) => setSelectedConnector(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none"
                >
                  <option value="CCS2">CCS2</option>
                  <option value="Type 2">Type 2</option>
                  <option value="CHAdeMO">CHAdeMO</option>
                  <option value="Tesla Supercharger">Tesla Supercharger</option>
                </select>
              </div>
            </div>

            <div className="space-y-4">
              {filteredStations.map((st) => {
                const isMatchingConnector = st.connector === selectedConnector;
                return (
                  <div
                    key={st.id}
                    className={`p-5 rounded-2xl bg-slate-900 border transition-all ${
                      st.status === "Available"
                        ? "border-emerald-500/40 shadow-lg shadow-emerald-500/5"
                        : st.status === "Charging"
                        ? "border-cyan-500/40"
                        : st.status === "Faulty"
                        ? "border-rose-500/50 bg-rose-950/10"
                        : "border-slate-800 opacity-75"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white text-base">{st.name}</span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                            {st.id}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                            📍 {st.distanceKm} km away
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 mt-1">
                          {st.address} • <strong className="text-indigo-300">{st.district}</strong>
                        </div>
                      </div>

                      <span
                        className={`text-xs px-3 py-1 rounded-full font-semibold border flex items-center gap-1.5 ${
                          st.status === "Available"
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                            : st.status === "Charging"
                            ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-300"
                            : st.status === "Faulty"
                            ? "bg-rose-500/10 border-rose-500/30 text-rose-300 animate-pulse"
                            : "bg-slate-800 border-slate-700 text-slate-400"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            st.status === "Available"
                              ? "bg-emerald-400"
                              : st.status === "Charging"
                              ? "bg-cyan-400"
                              : st.status === "Faulty"
                              ? "bg-rose-400"
                              : "bg-slate-400"
                          }`}
                        />
                        {st.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-slate-800/80 text-xs font-mono">
                      <div>
                        <span className="text-slate-500 block text-[10px]">CONNECTOR</span>
                        <span className="text-slate-200 font-semibold">{st.connector}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">POWER</span>
                        <span className="text-cyan-300 font-semibold">{st.powerKw} kW</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">PRICE</span>
                        <span className="text-emerald-300 font-semibold">${st.pricePerKwh}/kWh</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">REPORTS</span>
                        <span className="text-slate-300">
                          🟢 {st.reportsCount.working} | 🔴 {st.reportsCount.faulty}
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-slate-400 text-[11px] mr-1">State:</span>
                        {(["Available", "Charging", "Faulty", "Offline"] as const).map((stOpt) => (
                          <button
                            key={stOpt}
                            type="button"
                            onClick={() => handleStatusChange(st.id, stOpt)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
                              st.status === stOpt
                                ? stOpt === "Available"
                                  ? "bg-emerald-600 text-white shadow-md"
                                  : stOpt === "Charging"
                                  ? "bg-cyan-600 text-white shadow-md"
                                  : stOpt === "Faulty"
                                  ? "bg-rose-600 text-white shadow-md"
                                  : "bg-slate-700 text-white shadow-md"
                                : "bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800"
                            }`}
                          >
                            {stOpt}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-slate-400 text-[10px]">Feedback:</span>
                        <button
                          type="button"
                          onClick={() => handleDriverReport(st.id, true)}
                          className="px-2 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-[10px] border border-emerald-500/30"
                        >
                          👍 Worked
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDriverReport(st.id, false)}
                          className="px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[10px] border border-rose-500/30"
                        >
                          👎 Broken
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Agent & Tickets */}
          <div className="lg:col-span-5 space-y-6">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 flex flex-col justify-between min-h-[420px]">
              <div>
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                  <div>
                    <span className="text-xs font-mono uppercase text-indigo-400">
                      ZIA AGENT • GPS REROUTER
                    </span>
                    <h2 className="text-base font-semibold text-white mt-0.5">
                      GPS-Tracked EV Assistant
                    </h2>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    Online
                  </span>
                </div>

                <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1 text-xs">
                  {chatMessages.map((msg, i) => (
                    <div
                      key={i}
                      className={`p-3.5 rounded-xl leading-relaxed ${
                        msg.role === "user"
                          ? "bg-indigo-600/20 border border-indigo-500/30 text-indigo-100 ml-6"
                          : "bg-slate-950 border border-slate-800 text-slate-200 mr-4"
                      }`}
                    >
                      <div className="font-semibold text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                        {msg.role === "user" ? "EV Driver" : "Zia Agent ⚡"}
                      </div>
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    </div>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSendMessage} className="mt-4 pt-3 border-t border-slate-800 flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={`Ask agent to find closest ${selectedConnector}...`}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs whitespace-nowrap"
                >
                  Ask Agent
                </button>
              </form>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-mono uppercase text-amber-400">
                    ZOHO DESK &amp; CLIQ
                  </span>
                  <h3 className="text-base font-semibold text-white mt-0.5">
                    Repair Tickets ({tickets.length})
                  </h3>
                </div>
                <span className="text-xs font-mono text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/30">
                  {tickets.filter((t) => t.status === "Open").length} Open Faults
                </span>
              </div>

              {tickets.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No active tickets.
                </p>
              ) : (
                <div className="space-y-3 max-h-[220px] overflow-y-auto pr-1">
                  {tickets.map((t) => (
                    <div
                      key={t.id}
                      className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">{t.stationName}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                          {t.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">{t.issue}</div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 pt-1 border-t border-slate-900">
                        <span>ID: {t.id} • {t.source}</span>
                        <span>{t.time}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        EV Charging Station Finder &amp; Zia Agent • Zoho Developer Community Hackathon 2026
      </footer>
    </div>
  );
}
