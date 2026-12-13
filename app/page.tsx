"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { apiRequest } from "@/lib/api";

type OptionType = "CE" | "PE";
type Side = "BUY" | "SELL";
type Leg = { id: number; side: Side; type: OptionType; strike: number; lots: number; premium: number; expiry: string };
type Analysis = { maxProfit: number | "Unlimited"; maxLoss: number | "Unlimited"; breakevens: number[]; curve: Array<{ spot: number; expiryPnl: number; todayPnl: number }>; netGreeks: { delta: number; gamma: number; theta: number; vega: number } | null; legs: Array<{ premium: number; iv: number | null; ivError: string | null; greeks: { delta: number; gamma: number; theta: number; vega: number } | null }>; todayPnl: number; todayPnlPartial: boolean };
type Quote = { symbol: string; expiry: string; strike: number; type: OptionType; ltp: number; bid: number; ask: number; oi: number };

const strikes = [22000, 22100, 22200, 22300, 22400, 22500, 22600, 22700, 22800, 22900, 23000];
const samplePrice = (type: OptionType, strike: number) => Math.max(12, Math.round((type === "CE" ? 22500 - strike : strike - 22500) * (type === "CE" ? 0.47 : 0.45) + 173));
const subscribeAuth = (notify: () => void) => { window.addEventListener("optionlens-auth", notify); return () => window.removeEventListener("optionlens-auth", notify); };
const currentToken = () => localStorage.getItem("optionlens-token") || "";
const serverToken = () => "";
const initialLegs: Leg[] = [
  { id: 1, side: "BUY", type: "CE", strike: 22400, lots: 1, premium: samplePrice("CE", 22400), expiry: "2026-12-17" },
  { id: 2, side: "SELL", type: "CE", strike: 22700, lots: 1, premium: samplePrice("CE", 22700), expiry: "2026-12-17" },
];

function pnlAt(legs: Leg[], spot: number, lotSize: number) {
  return legs.reduce((sum, leg) => {
    const intrinsic = leg.type === "CE" ? Math.max(spot - leg.strike, 0) : Math.max(leg.strike - spot, 0);
    return sum + (leg.side === "BUY" ? 1 : -1) * (intrinsic - leg.premium) * leg.lots * lotSize;
  }, 0);
}

function PayoffChart({ legs, lotSize, spot, curve }: { legs: Leg[]; lotSize: number; spot: number; curve?: Analysis["curve"] }) {
  const width = 760, height = 250, pad = { left: 56, right: 18, top: 16, bottom: 32 };
  const low = curve?.length ? curve[0].spot : Math.max(0, Math.min(...legs.map(x => x.strike), spot) * 0.985);
  const high = curve?.length ? curve[curve.length - 1].spot : Math.max(...legs.map(x => x.strike), spot) * 1.015;
  const values = curve?.length ? curve.map(p => ({ x: p.spot, y: p.expiryPnl })) : Array.from({ length: 81 }, (_, i) => {
    const x = low + (high - low) * i / 80;
    return { x, y: pnlAt(legs, x, lotSize) };
  });
  const todayValues = curve?.length ? curve.map(p => ({ x: p.spot, y: p.todayPnl })) : [];
  const allValues = [...values, ...todayValues];
  const minY = Math.min(0, ...allValues.map(p => p.y)), maxY = Math.max(0, ...allValues.map(p => p.y));
  const yRange = Math.max(maxY - minY, 1);
  const px = (x: number) => pad.left + (x - low) / (high - low) * (width - pad.left - pad.right);
  const py = (y: number) => pad.top + (maxY - y) / yRange * (height - pad.top - pad.bottom);
  const path = values.map((p, i) => `${i ? "L" : "M"}${px(p.x)},${py(p.y)}`).join(" ");
  const todayPath = todayValues.map((p, i) => `${i ? "L" : "M"}${px(p.x)},${py(p.y)}`).join(" ");
  const zeroY = py(0), spotX = px(spot);
  return <svg viewBox={`0 0 ${width} ${height}`} className="h-[250px] w-full" role="img" aria-label="Expiry payoff chart">
    {[0, .25, .5, .75, 1].map(t => <g key={t}><line x1={pad.left} x2={width - pad.right} y1={pad.top + t * (height - pad.top - pad.bottom)} y2={pad.top + t * (height - pad.top - pad.bottom)} stroke="#263344" strokeDasharray="3 5"/><text x={pad.left - 9} y={pad.top + t * (height - pad.top - pad.bottom) + 4} textAnchor="end" fill="#8190a3" fontSize="10">₹{Math.round(maxY - t * yRange).toLocaleString("en-IN")}</text></g>)}
    <line x1={pad.left} x2={width - pad.right} y1={zeroY} y2={zeroY} stroke="#738197"/>
    <line x1={spotX} x2={spotX} y1={pad.top} y2={height - pad.bottom} stroke="#f5b544" strokeDasharray="4 4"/>
    <path d={path} fill="none" stroke="#57d6ae" strokeWidth="3" strokeLinejoin="round"/>
    {todayPath && <path d={todayPath} fill="none" stroke="#79a9ff" strokeWidth="2" strokeLinejoin="round"/>}
    {[low, (low + high) / 2, high].map(x => <text key={x} x={px(x)} y={height - 9} textAnchor="middle" fill="#8190a3" fontSize="10">{Math.round(x).toLocaleString("en-IN")}</text>)}
    <text x={spotX + 5} y={pad.top + 12} fill="#f5b544" fontSize="10">SPOT</text>
  </svg>;
}

export default function Home() {
  const [legs, setLegs] = useState(initialLegs);
  const [symbol, setSymbol] = useState("NIFTY");
  const [spot, setSpot] = useState(22500);
  const [lotSize, setLotSize] = useState(75);
  const [fileName, setFileName] = useState("Upload option chain CSV");
  const [uploadMessage, setUploadMessage] = useState("");
  const [tab, setTab] = useState<"analysis" | "chain">("analysis");
  const token = useSyncExternalStore(subscribeAuth, currentToken, serverToken);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshotId, setSnapshotId] = useState("");
  const [snapshotTime, setSnapshotTime] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [explanation, setExplanation] = useState("");
  const [actionError, setActionError] = useState("");
  const [strategyName, setStrategyName] = useState("My strategy");
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [expiries, setExpiries] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);


  const summary = useMemo(() => {
    const credit = legs.reduce((s, l) => s + (l.side === "SELL" ? l.premium : -l.premium) * l.lots * lotSize, 0);
    const strikesUsed = [...new Set(legs.map(l => l.strike))].sort((a, b) => a - b);
    const candidates = [0, ...strikesUsed, Math.max(...strikesUsed) * 2];
    const values = candidates.map(x => pnlAt(legs, x, lotSize));
    const callSlope = legs.reduce((s, l) => s + (l.type === "CE" ? (l.side === "BUY" ? 1 : -1) * l.lots * lotSize : 0), 0);
    const max = callSlope > 0 ? Infinity : Math.max(...values);
    const min = callSlope < 0 ? -Infinity : Math.min(...values);
    const breakevens: number[] = [];
    const sorted = [...new Set([0, ...strikesUsed])].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], b = sorted[i + 1], pa = pnlAt(legs, a, lotSize), pb = pnlAt(legs, b, lotSize);
      if (pa === 0) breakevens.push(a);
      if (pa * pb < 0) breakevens.push(a + (b - a) * -pa / (pb - pa));
    }
    const last = sorted.at(-1) ?? 0, lastPnl = pnlAt(legs, last, lotSize);
    if (lastPnl === 0) breakevens.push(last);
    if (callSlope && lastPnl / -callSlope > last) breakevens.push(last + lastPnl / -callSlope);
    return { credit, max, min, breakevens: [...new Set(breakevens.map(x => Math.round(x)))] };
  }, [legs, lotSize]);
  const shownMax = analysis?.maxProfit ?? summary.max;
  const shownMin = analysis?.maxLoss ?? summary.min;
  const shownBreakevens = analysis?.breakevens ?? summary.breakevens;

  function addLeg() {
    if (legs.length >= 4) return;
    const type: OptionType = "CE", strike = 22500;
    setLegs(current => [...current, { id: Date.now(), side: "BUY", type, strike, lots: 1, premium: samplePrice(type, strike), expiry: expiries[0] || "2026-12-17" }]);
  }
  function updateLeg(id: number, key: keyof Leg, value: string) {
    setLegs(current => current.map(leg => {
      if (leg.id !== id) return leg;
      const next = { ...leg };
      if (key === "side" || key === "type" || key === "expiry") (next as unknown as Record<string, unknown>)[key] = value;
      else (next as unknown as Record<string, unknown>)[key] = Number(value);
      if (key === "strike" || key === "type" || key === "expiry") next.premium = quotes.find(q => q.type === next.type && q.strike === next.strike && q.expiry === next.expiry)?.ltp ?? samplePrice(next.type, next.strike);
      return next;
    }));
  }
  function preset(name: "straddle" | "spread" | "condor") {
    const make = (id: number, side: Side, type: OptionType, strike: number): Leg => ({ id, side, type, strike, lots: 1, premium: samplePrice(type, strike), expiry: "2026-12-17" });
    const selected = name === "straddle" ? [make(1, "BUY", "CE", 22500), make(2, "BUY", "PE", 22500)] : name === "condor" ? [make(1, "BUY", "PE", 22100), make(2, "SELL", "PE", 22300), make(3, "SELL", "CE", 22700), make(4, "BUY", "CE", 22900)] : [make(1, "BUY", "CE", 22400), make(2, "SELL", "CE", 22700)];
    setLegs(selected.map(leg => ({ ...leg, expiry: expiries[0] || leg.expiry, premium: quotes.find(q => q.type === leg.type && q.strike === leg.strike && q.expiry === (expiries[0] || leg.expiry))?.ltp ?? leg.premium })));
  }
  async function handleUpload(file?: File) {
    if (!file) return;
    if (!snapshotTime) { setActionError("Enter the option-chain snapshot time in IST."); return; }
    setBusy(true); setActionError("");
    try {
      const form = new FormData();
      const timePart = snapshotTime.split("T")[1] ?? "";
      const timestampWithSeconds = timePart.split(":").length >= 3 ? snapshotTime : `${snapshotTime}:00`;
      form.set("file", file); form.set("symbol", symbol); form.set("spot", String(spot)); form.set("lotSize", String(lotSize)); form.set("snapshotTime", `${timestampWithSeconds}+05:30`);
      const saved = await apiRequest<{ _id: string; expiries: string[]; rows: Quote[] }>("/chains/upload", { method: "POST", body: form }, token);
      setSnapshotId(saved._id); setQuotes(saved.rows); setExpiries(saved.expiries); setFileName(file.name); setUploadMessage(`Saved snapshot with ${saved.rows.length} validated quotes.`);
      if (saved.expiries?.[0]) { setLegs(current => current.map(l => ({ ...l, expiry: saved.expiries[0], premium: saved.rows.find(q => q.type === l.type && q.strike === l.strike && q.expiry === saved.expiries[0])?.ltp ?? l.premium }))); }
      setAnalysis(null);
    } catch (error) { setActionError((error as Error).message); }
    finally { setBusy(false); }
  }

  async function authenticate() {
    setBusy(true); setActionError("");
    try {
      const session = await apiRequest<{ accessToken: string }>(`/auth/${authMode}`, { method: "POST", body: JSON.stringify({ email, password }) });
      localStorage.setItem("optionlens-token", session.accessToken); window.dispatchEvent(new Event("optionlens-auth"));
    } catch (error) { setActionError((error as Error).message); }
    finally { setBusy(false); }
  }
  async function analyze() {
    if (!snapshotId) { setActionError("Upload an option chain first."); return; }
    setBusy(true); setActionError("");
    try {
      const result = await apiRequest<Analysis>("/strategies/analyze", { method: "POST", body: JSON.stringify({ chainId: snapshotId, legs: legs.map(({ side, type, strike, lots, expiry }) => ({ side, type, strike, lots, expiry })) }) }, token);
      setAnalysis(result); setTab("analysis");
    } catch (error) { setActionError((error as Error).message); }
    finally { setBusy(false); }
  }
  async function saveStrategy() {
    setBusy(true); setActionError("");
    try {
      await apiRequest("/strategies", { method: "POST", body: JSON.stringify({ name: strategyName, underlying: symbol, expiry: legs[0].expiry, legs: legs.map(({ side, type, strike, lots, expiry }) => ({ side, type, strike, lots, expiry })) }) }, token);
      setUploadMessage("Strategy saved to your account.");
    } catch (error) { setActionError((error as Error).message); }
    finally { setBusy(false); }
  }
  async function explainStrategy() {
    if (!analysis) { setActionError("Run an analysis before requesting an explanation."); return; }
    setBusy(true); setActionError("");
    try {
      const response = await apiRequest<{ explanation: string }>("/explain", { method: "POST", body: JSON.stringify({ legs: analysis.legs, results: analysis }) }, token);
      setExplanation(response.explanation);
    } catch (error) { setActionError((error as Error).message); }
    finally { setBusy(false); }
  }

  return <><main className="min-h-screen bg-[#0b111a] text-[#eaf0f5]">
    <aside className="fixed inset-y-0 left-0 hidden w-[76px] flex-col items-center border-r border-[#1d2938] bg-[#0e1621] py-6 lg:flex">
      <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#45c6a2] text-lg font-black text-[#071510]">O</div>
      <div className="mt-12 flex flex-col gap-4 text-[#718096]"><button aria-label="Analysis" className="rounded-lg bg-[#192a35] p-3 text-[#57d6ae]">⌁</button><button aria-label="Saved strategies" className="p-3">▤</button><button aria-label="Settings" className="p-3">⚙</button></div>
      <div className="mt-auto h-9 w-9 rounded-full border border-[#405163] bg-[#1a2937] text-center text-xs leading-9 text-[#b9c8d5]">SK</div>
    </aside>
    <div className="lg:pl-[76px]">
      <header className="flex h-[70px] items-center justify-between border-b border-[#1d2938] px-5 sm:px-8">
        <div className="flex items-center gap-3"><div className="grid h-8 w-8 place-items-center rounded-lg bg-[#45c6a2] font-black text-[#071510] lg:hidden">O</div><div><div className="text-sm font-semibold tracking-wide">OPTIONLENS <span className="ml-2 rounded border border-[#334557] px-1.5 py-0.5 text-[9px] font-medium text-[#8ea2b5]">STRATEGY LAB</span></div><div className="mt-0.5 text-[11px] text-[#8190a3]">Options analysis workspace</div></div></div>
        <div className="flex items-center gap-3"><div className="hidden items-center gap-2 text-xs text-[#9baaba] sm:flex"><span className="h-2 w-2 rounded-full bg-[#57d6ae]"/> {analysis ? "Analysis ready" : "Snapshot required"}</div><input aria-label="Strategy name" value={strategyName} onChange={e => setStrategyName(e.target.value)} className="hidden w-32 rounded-lg border border-[#304050] bg-transparent px-2 py-2 text-xs sm:block"/><button onClick={saveStrategy} disabled={busy || !token} className="rounded-lg border border-[#304050] px-3 py-2 text-xs text-[#c3d0dc] disabled:opacity-40">Save strategy</button><button onClick={() => { localStorage.removeItem("optionlens-token"); window.dispatchEvent(new Event("optionlens-auth")); }} className="rounded-lg border border-[#304050] px-3 py-2 text-xs text-[#c3d0dc]">{token ? "Log out" : "Sign in"}</button></div>
      </header>
      <div className="mx-auto max-w-[1480px] px-4 py-6 sm:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><div className="mb-2 flex items-center gap-2 text-[11px] text-[#8190a3]"><span>WORKSPACE</span><span>/</span><span className="text-[#becbd7]">NEW ANALYSIS</span></div><h1 className="text-2xl font-semibold tracking-tight">Strategy builder</h1><p className="mt-1 text-sm text-[#8594a6]">Shape a position. See the risk before you place it.</p></div><div className="flex gap-2"><button onClick={() => preset("straddle")} className="rounded-lg border border-[#263646] px-3 py-2 text-xs text-[#adbac8] hover:border-[#57d6ae]">Long straddle</button><button onClick={() => preset("spread")} className="rounded-lg border border-[#263646] px-3 py-2 text-xs text-[#adbac8] hover:border-[#57d6ae]">Bull call spread</button><button onClick={() => preset("condor")} className="rounded-lg border border-[#263646] px-3 py-2 text-xs text-[#adbac8] hover:border-[#57d6ae]">Iron condor</button></div></div>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
          <section className="space-y-5">
            <div className="grid gap-3 rounded-xl border border-[#223142] bg-[#111b27] p-4 sm:grid-cols-5">
              <label className="text-[10px] font-semibold uppercase tracking-widest text-[#78899c]">Underlying<select value={symbol} onChange={e => { setSymbol(e.target.value); setSnapshotId(""); setQuotes([]); setExpiries([]); setAnalysis(null); }} className="mt-2 block w-full rounded-lg border border-[#2b3a4a] bg-[#0c141e] px-3 py-2.5 text-sm font-medium text-white outline-none"><option>NIFTY</option><option>BANKNIFTY</option></select></label>
              <label className="text-[10px] font-semibold uppercase tracking-widest text-[#78899c]">Spot price<input type="number" value={spot} onChange={e => { setSpot(Number(e.target.value)); setSnapshotId(""); setAnalysis(null); }} className="mt-2 block w-full rounded-lg border border-[#2b3a4a] bg-[#0c141e] px-3 py-2.5 text-sm font-medium text-white outline-none"/></label>
              <label className="text-[10px] font-semibold uppercase tracking-widest text-[#78899c]">Lot size<input type="number" value={lotSize} onChange={e => { setLotSize(Number(e.target.value)); setSnapshotId(""); setAnalysis(null); }} className="mt-2 block w-full rounded-lg border border-[#2b3a4a] bg-[#0c141e] px-3 py-2.5 text-sm font-medium text-white outline-none"/></label>
              <label className="text-[10px] font-semibold uppercase tracking-widest text-[#78899c]">Snapshot time (IST)<input type="datetime-local" required value={snapshotTime} onChange={e => { setSnapshotTime(e.target.value); setSnapshotId(""); setAnalysis(null); }} className="mt-2 block w-full rounded-lg border border-[#2b3a4a] bg-[#0c141e] px-2 py-2.5 text-xs font-medium text-white outline-none"/></label>
              <div className="flex flex-col justify-end gap-2"><input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={e => handleUpload(e.target.files?.[0])}/><button disabled={busy || !token} onClick={() => fileRef.current?.click()} className="w-full rounded-lg border border-dashed border-[#3a5265] bg-[#12202b] px-3 py-[11px] text-left text-xs text-[#a8b9c8] hover:border-[#57d6ae] disabled:opacity-40"><span className="mr-2 text-[#57d6ae]">↑</span>{busy ? "Working…" : fileName}</button><a href="/sample-chain.csv" download="optionlens-sample-chain.csv" className="text-center text-[11px] text-[#57d6ae] underline-offset-4 hover:underline">Download sample CSV</a></div>
            </div>
            {uploadMessage && <div className="rounded-lg border border-[#304456] bg-[#111c28] px-4 py-3 text-xs text-[#b9c9d7]">{uploadMessage}</div>}
            {actionError && <div role="alert" className="whitespace-pre-line rounded-lg border border-[#67403f] bg-[#241615] px-4 py-3 text-xs text-[#ff9a8f]">{actionError}</div>}
            <div className="overflow-hidden rounded-xl border border-[#223142] bg-[#111b27]">
              <div className="flex items-center justify-between border-b border-[#223142] px-5 py-4"><div><h2 className="text-sm font-semibold">Position legs <span className="ml-2 rounded bg-[#202d3a] px-2 py-1 text-[10px] text-[#95a6b6]">{legs.length} / 4</span></h2><p className="mt-1 text-xs text-[#78899c]">Select a contract and position direction</p></div><button onClick={addLeg} disabled={legs.length >= 4} className="rounded-lg bg-[#1b3836] px-3 py-2 text-xs font-medium text-[#69dfba] disabled:opacity-40">＋ Add leg</button></div>
              <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left"><thead className="bg-[#0d1620] text-[9px] uppercase tracking-widest text-[#718196]"><tr>{["Action", "Type", "Expiry", "Strike", "Lots", "Market LTP", ""].map(x => <th key={x} className="px-4 py-3 font-medium">{x}</th>)}</tr></thead><tbody>{legs.map((leg, index) => <tr key={leg.id} className="border-t border-[#202d3a]"><td className="px-4 py-3"><select value={leg.side} onChange={e => updateLeg(leg.id, "side", e.target.value)} className={`rounded-md border bg-[#111b27] px-2 py-1.5 text-xs font-semibold ${leg.side === "BUY" ? "border-[#28564b] text-[#65dbb5]" : "border-[#67403f] text-[#ef8b7d]"}`}><option>BUY</option><option>SELL</option></select></td><td className="px-4 py-3"><select value={leg.type} onChange={e => updateLeg(leg.id, "type", e.target.value)} className="rounded-md border border-[#2b3a4a] bg-[#111b27] px-2 py-1.5 text-xs"><option>CE</option><option>PE</option></select></td><td className="px-4 py-3"><select value={leg.expiry} onChange={e => updateLeg(leg.id, "expiry", e.target.value)} className="rounded-md border border-[#2b3a4a] bg-[#111b27] px-2 py-1.5 text-xs">{(expiries.length ? expiries : ["2026-12-17"]).map(d => <option key={d}>{d}</option>)}</select></td><td className="px-4 py-3"><select value={leg.strike} onChange={e => updateLeg(leg.id, "strike", e.target.value)} className="rounded-md border border-[#2b3a4a] bg-[#111b27] px-2 py-1.5 text-xs">{(quotes.length ? [...new Set(quotes.filter(q => q.type === leg.type && q.expiry === leg.expiry).map(q => q.strike))] : strikes).map(s => <option key={s}>{s}</option>)}</select></td><td className="px-4 py-3"><input type="number" min="1" value={leg.lots} onChange={e => updateLeg(leg.id, "lots", e.target.value)} className="w-14 rounded-md border border-[#2b3a4a] bg-[#111b27] px-2 py-1.5 text-xs"/></td><td className="px-4 py-3 font-mono text-xs text-[#c0ccd7]">₹{(quotes.find(q => q.type === leg.type && q.strike === leg.strike && q.expiry === leg.expiry)?.ltp ?? leg.premium).toFixed(2)}</td><td className="px-4 py-3 text-right"><button onClick={() => setLegs(current => current.filter(x => x.id !== leg.id))} disabled={legs.length <= 1} aria-label={`Remove leg ${index + 1}`} className="text-[#718196] hover:text-[#ef8b7d] disabled:opacity-30">×</button></td></tr>)}</tbody></table></div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#202d3a] px-5 py-3 text-xs"><span className="text-[#8190a3]">Net premium <b className={`ml-2 font-mono ${summary.credit >= 0 ? "text-[#65dbb5]" : "text-[#ef8b7d]"}`}>{summary.credit >= 0 ? "CREDIT" : "DEBIT"} ₹{Math.abs(summary.credit).toLocaleString("en-IN")}</b></span><span className="text-[#718196]">Prices are demo quotes until a chain is uploaded</span></div>
            </div>
            <div className="rounded-xl border border-[#223142] bg-[#111b27] p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Strategy P&amp;L</h2><p className="mt-1 text-xs text-[#78899c]">Expiry payoff and Black–Scholes value today</p></div><div className="flex items-center gap-4 text-[10px] text-[#9aabba]"><span className="flex items-center gap-2"><i className="h-0.5 w-4 bg-[#57d6ae]"/>Expiry P&amp;L</span><span className="flex items-center gap-2"><i className="h-0.5 w-4 bg-[#79a9ff]"/>Today value</span></div></div><PayoffChart legs={legs} lotSize={lotSize} spot={spot} curve={analysis?.curve}/><button onClick={analyze} disabled={busy || !token || !snapshotId} className="mt-3 rounded-lg bg-[#44c5a1] px-4 py-2.5 text-xs font-semibold text-[#071510] disabled:opacity-40">{busy ? "Calculating…" : "Run analysis"}</button></div>
            <div className="rounded-xl border border-[#223142] bg-[#111b27]">
              <div className="flex border-b border-[#223142] px-5"><button onClick={() => setTab("analysis")} className={`border-b-2 px-1 py-4 text-xs ${tab === "analysis" ? "border-[#57d6ae] text-white" : "border-transparent text-[#8190a3]"}`}>Risk analysis</button><button onClick={() => setTab("chain")} className={`ml-6 border-b-2 px-1 py-4 text-xs ${tab === "chain" ? "border-[#57d6ae] text-white" : "border-transparent text-[#8190a3]"}`}>Option chain</button></div>
              {tab === "analysis" ? <div className="space-y-4 p-4"><div className="grid gap-3 sm:grid-cols-4">{[["MAX PROFIT", shownMax === "Unlimited" ? "Unlimited" : `₹${Math.round(Number(shownMax)).toLocaleString("en-IN")}`, "text-[#62d6b0]"], ["MAX LOSS", shownMin === "Unlimited" ? "Unlimited" : `₹${Math.round(Math.abs(Number(shownMin))).toLocaleString("en-IN")}`, "text-[#ef8b7d]"], ["BREAKEVENS", shownBreakevens.map(n => `₹${n.toLocaleString("en-IN")}`).join(" · ") || "—", "text-[#e5edf3]"], ["TODAY P&L", analysis ? `₹${Math.round(analysis.todayPnl).toLocaleString("en-IN")}` : "Run analysis", "text-[#e5edf3]"]].map(([label, value, color]) => <div key={label} className="rounded-lg border border-[#243444] bg-[#0e1721] p-4"><div className="text-[9px] font-semibold tracking-widest text-[#78899c]">{label}</div><div className={`mt-2 text-lg font-semibold ${color}`}>{value}</div></div>)}</div>{analysis && <><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[["DELTA", analysis.netGreeks?.delta], ["GAMMA", analysis.netGreeks?.gamma], ["THETA / DAY", analysis.netGreeks?.theta], ["VEGA / IV PT", analysis.netGreeks?.vega]].map(([label, value]) => <div key={String(label)} className="rounded-lg border border-[#243444] bg-[#0e1721] p-3"><div className="text-[9px] tracking-widest text-[#78899c]">{label}</div><div className="mt-1 font-mono text-sm">{typeof value === "number" ? value.toFixed(3) : "Unavailable"}</div></div>)}</div><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead className="text-[9px] uppercase tracking-widest text-[#718196]"><tr>{["Side", "Contract", "Lots", "LTP", "IV", "Delta", "Gamma", "Theta", "Vega"].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead><tbody>{analysis.legs.map((l, i) => <tr key={i} className="border-t border-[#202d3a]"><td className="px-3 py-2">{legs[i].side}</td><td className="px-3 py-2">{legs[i].strike} {legs[i].type} · {legs[i].expiry}</td><td className="px-3 py-2">{legs[i].lots}</td><td className="px-3 py-2">₹{l.premium.toFixed(2)}</td><td className="px-3 py-2">{l.iv === null ? l.ivError : `${(l.iv * 100).toFixed(2)}%`}</td><td className="px-3 py-2">{l.greeks?.delta?.toFixed(3) ?? "—"}</td><td className="px-3 py-2">{l.greeks?.gamma?.toFixed(5) ?? "—"}</td><td className="px-3 py-2">{l.greeks?.theta?.toFixed(2) ?? "—"}</td><td className="px-3 py-2">{l.greeks?.vega?.toFixed(2) ?? "—"}</td></tr>)}</tbody></table></div></>}</div> : <div className="overflow-x-auto p-4"><table className="w-full min-w-[650px] text-left text-xs"><thead className="text-[9px] uppercase tracking-widest text-[#718196]"><tr>{["Expiry", "Strike", "Type", "LTP", "Bid", "Ask", "OI"].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead><tbody>{quotes.map((q, i) => <tr key={i} className="border-t border-[#202d3a]"><td className="px-3 py-2">{q.expiry}</td><td className="px-3 py-2">{q.strike}</td><td className="px-3 py-2">{q.type}</td><td className="px-3 py-2">₹{q.ltp}</td><td className="px-3 py-2">₹{q.bid}</td><td className="px-3 py-2">₹{q.ask}</td><td className="px-3 py-2">{q.oi.toLocaleString("en-IN")}</td></tr>)}</tbody></table>{!quotes.length && <p className="p-3 text-[#8594a6]">Upload a CSV to view its option quotes.</p>}</div>}
            </div>
          </section>
          <aside className="space-y-5">
            <div className="rounded-xl border border-[#223142] bg-[#111b27] p-5"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Position overview</h2><span className="rounded-full bg-[#1d2e38] px-2.5 py-1 text-[9px] font-medium text-[#62d6b0]">{analysis ? "ANALYZED" : "DRAFT"}</span></div><div className="mt-5 rounded-lg bg-[#0e1721] p-4"><div className="text-[10px] uppercase tracking-widest text-[#78899c]">Market</div><div className="mt-2 flex items-baseline justify-between"><div className="text-lg font-semibold">{symbol}</div><div className="font-mono text-sm">₹{spot.toLocaleString("en-IN")}</div></div><div className="mt-1 text-xs text-[#62d6b0]">{snapshotId ? "Uploaded snapshot" : "Upload a CSV snapshot"}</div></div><div className="mt-5 space-y-3 text-xs"><div className="flex justify-between"><span className="text-[#8190a3]">Strategy legs</span><span>{legs.length}</span></div><div className="flex justify-between"><span className="text-[#8190a3]">Total contracts</span><span>{legs.reduce((s, l) => s + l.lots * lotSize, 0)}</span></div><div className="flex justify-between"><span className="text-[#8190a3]">Risk / reward</span><span className="text-[#c4d1dc]">{analysis ? "Calculated" : "Awaiting analysis"}</span></div></div><button onClick={explainStrategy} disabled={busy || !analysis} className="mt-5 w-full rounded-lg bg-[#44c5a1] px-4 py-3 text-xs font-semibold text-[#071510] hover:bg-[#61d9b7] disabled:opacity-40">Explain this strategy <span className="ml-1">↗</span></button>{explanation && <p className="mt-3 whitespace-pre-line rounded-lg bg-[#0e1721] p-3 text-xs leading-5 text-[#b5c8d5]">{explanation}</p>}</div>
            <div className="rounded-xl border border-[#263c43] bg-[#10221f] p-5"><div className="flex items-center gap-2 text-xs font-semibold text-[#68dabb]"><span>◉</span> ENGINE NOTES</div><p className="mt-3 text-xs leading-5 text-[#9db4b0]">Expiry payoff reflects intrinsic value less the entry premium. Greeks and the theoretical value today require a validated snapshot and implied volatility.</p></div>
            <div className="rounded-xl border border-[#223142] bg-[#111b27] p-5"><div className="text-xs font-semibold">How to read this</div><p className="mt-2 text-xs leading-5 text-[#8594a6]">The curve shows estimated expiry P&amp;L. The vertical marker is the current underlying price. A value above zero is a profit before fees and taxes.</p></div>
          </aside>
        </div>
        <footer className="mt-6 border-t border-[#1d2938] py-4 text-[10px] leading-5 text-[#718196]">Educational analysis only. Option pricing uses the uploaded snapshot and is not investment advice.</footer>
      </div>
    </div>
  </main>{!token && <div className="fixed inset-0 z-50 grid place-items-center bg-[#050910]/90 p-4"><form onSubmit={e => { e.preventDefault(); void authenticate(); }} className="w-full max-w-sm rounded-2xl border border-[#2b3a4a] bg-[#111b27] p-6 shadow-2xl"><div className="text-xs font-semibold tracking-widest text-[#57d6ae]">OPTIONLENS</div><h2 className="mt-3 text-xl font-semibold">{authMode === "login" ? "Welcome back" : "Create your account"}</h2><p className="mt-1 text-xs text-[#8594a6]">Sign in to upload chains and save analyses.</p><label className="mt-5 block text-xs text-[#9baaba]">Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} className="mt-2 w-full rounded-lg border border-[#304050] bg-[#0c141e] px-3 py-2.5 text-sm text-white"/></label><label className="mt-4 block text-xs text-[#9baaba]">Password<input type="password" minLength={8} required value={password} onChange={e => setPassword(e.target.value)} className="mt-2 w-full rounded-lg border border-[#304050] bg-[#0c141e] px-3 py-2.5 text-sm text-white"/></label>{actionError && <p role="alert" className="mt-3 whitespace-pre-line text-xs text-[#ff9a8f]">{actionError}</p>}<button disabled={busy} className="mt-5 w-full rounded-lg bg-[#44c5a1] px-4 py-3 text-sm font-semibold text-[#071510] disabled:opacity-40">{busy ? "Please wait…" : authMode === "login" ? "Sign in" : "Sign up"}</button><button type="button" onClick={() => { setAuthMode(authMode === "login" ? "signup" : "login"); setActionError(""); }} className="mt-4 w-full text-xs text-[#91a2b4]">{authMode === "login" ? "Need an account? Sign up" : "Already registered? Sign in"}</button></form></div>}</>;
}
