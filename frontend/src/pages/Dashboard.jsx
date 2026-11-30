import { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Users, UserCheck, Clock, UserX, HelpCircle, ScanFace, Database, RefreshCw, Sparkles, Activity, ShieldCheck, Cpu,
} from 'lucide-react';
import {
  BarChart, Bar, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, Legend, CartesianGrid, ResponsiveContainer,
} from 'recharts';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fmtTime, fmtDateTime, STATUS_STYLE } from '../utils.js';
import { ErrorBox, Empty, Badge, Skeleton } from '../ui.jsx';

const REFRESH_MS = 20000;
const reduced = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- hooks ---------- */
function useCountUp(target, ms = 1000) {
  const [val, setVal] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const to = Number(target) || 0;
    const from = prev.current;
    if (reduced() || from === to) { setVal(to); prev.current = to; return undefined; }
    let raf;
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setVal(from + (to - from) * e);
      if (p < 1) raf = requestAnimationFrame(tick); else prev.current = to;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); prev.current = to; };
  }, [target, ms]);
  return val;
}

function useNow() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function usePolling(fn, ms) {
  const [state, setState] = useState({ data: null, error: null, loading: true, refreshing: false });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const load = useCallback(async (silent) => {
    setState((s) => ({ ...s, loading: !silent && !s.data, refreshing: !!s.data }));
    try {
      const d = await fnRef.current();
      setState({ data: d, error: null, loading: false, refreshing: false });
    } catch (e) {
      setState((s) => ({ ...s, error: e.message || 'Error', loading: false, refreshing: false }));
    }
  }, []);
  useEffect(() => {
    load(false);
    const id = setInterval(() => { if (!document.hidden) load(true); }, ms);
    return () => clearInterval(id);
  }, [load, ms]);
  return { ...state, reload: () => load(false) };
}

/* ---------- small components ---------- */
const greeting = (h) => (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening');
const delay = (i) => ({ animationDelay: `${i * 70}ms` });

function CountNumber({ value, decimals = 0, suffix = '' }) {
  const v = useCountUp(value);
  return <>{decimals ? v.toFixed(decimals) : Math.round(v)}{suffix}</>;
}

function Stat({ icon: Icon, label, value, grad, i }) {
  return (
    <div style={delay(i)} className="card card-hover group relative animate-fade-up overflow-hidden p-4">
      <div className={`absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-10 blur-xl transition-opacity duration-300 group-hover:opacity-25 ${grad}`} />
      <div className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-md transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 ${grad}`}>
        <Icon size={20} />
      </div>
      <div className="text-3xl font-bold tabular-nums text-slate-900"><CountNumber value={value} /></div>
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
    </div>
  );
}

function RateRing({ value }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const id = setTimeout(() => setOn(true), 120); return () => clearTimeout(id); }, []);
  const r = 62;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const color = pct >= 85 ? '#10b981' : pct >= 60 ? '#f59e0b' : '#ef4444';
  return (
    <div className="relative mx-auto h-44 w-44">
      <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90">
        <circle cx="75" cy="75" r={r} fill="none" stroke="#e2e8f0" strokeWidth="12" />
        <circle
          cx="75" cy="75" r={r} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={on ? c * (1 - pct / 100) : c}
          style={{ transition: reduced() ? 'none' : 'stroke-dashoffset 1.3s cubic-bezier(.22,1,.36,1), stroke .4s', filter: `drop-shadow(0 0 6px ${color}66)` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-4xl font-bold tabular-nums text-slate-900"><CountNumber value={pct} decimals={1} suffix="%" /></div>
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Attendance</div>
      </div>
    </div>
  );
}

function Panel({ title, icon: Icon, right, i = 0, className = '', children }) {
  return (
    <div style={delay(i)} className={`card card-hover animate-fade-up p-4 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold text-slate-800">
          {Icon && <Icon size={16} className="text-indigo-500" />}{title}
        </h2>
        {right}
      </div>
      {children}
    </div>
  );
}

function GroupBar({ g, i }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const id = setTimeout(() => setOn(true), 150 + i * 80); return () => clearTimeout(id); }, [i]);
  const total = g.total || 0;
  const pct = (n) => (total ? (n / total) * 100 : 0);
  const done = pct(g.present + g.late);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="font-medium text-slate-700">{g.name}</span>
        <span className="text-xs text-slate-500">
          <span className="font-semibold text-emerald-600">{g.present}</span> present
          {g.late > 0 && <> · <span className="font-semibold text-amber-600">{g.late}</span> late</>}
          {g.absent > 0 && <> · <span className="font-semibold text-red-600">{g.absent}</span> absent</>}
          {' '}/ {total} · {Math.round(done)}%
        </span>
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
        {[['present', 'bg-emerald-500'], ['late', 'bg-amber-400'], ['absent', 'bg-red-400']].map(([k, cls]) => (
          <div key={k} className={cls} style={{ width: on ? `${pct(g[k])}%` : '0%', transition: reduced() ? 'none' : 'width 1s cubic-bezier(.22,1,.36,1)' }} />
        ))}
      </div>
    </div>
  );
}

const OUTCOME_META = [
  { key: 'marked', label: 'Marked', color: '#10b981' },
  { key: 'already', label: 'Already marked', color: '#6366f1' },
  { key: 'unknown', label: 'Unknown', color: '#f59e0b' },
  { key: 'spoof', label: 'Spoof blocked', color: '#ef4444' },
];

function initials(name) {
  return (name || '?').split(' ').filter(Boolean).map((s) => s[0]).slice(0, 2).join('').toUpperCase();
}
const AV = ['from-indigo-500 to-violet-500', 'from-emerald-500 to-teal-500', 'from-amber-500 to-orange-500', 'from-sky-500 to-blue-500', 'from-pink-500 to-rose-500'];
const avGrad = (s = '') => AV[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];

function DashSkeleton() {
  return (
    <div>
      <Skeleton className="mb-6 h-40 w-full !rounded-2xl" />
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 !rounded-xl" />)}
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Skeleton className="h-72 !rounded-xl" /><Skeleton className="h-72 !rounded-xl" /><Skeleton className="h-72 !rounded-xl" />
      </div>
    </div>
  );
}

/* ---------- page ---------- */
export default function Dashboard() {
  const { role } = useAuth();
  const { data, loading, error, refreshing, reload } = usePolling(() => api.get('/dashboard'), REFRESH_MS);
  const now = useNow();
  const anim = !reduced();

  if (loading && !data) return <DashSkeleton />;
  if (error && !data) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;

  const t = data.totals || {};
  const week = (data.week || []).map((w) => ({ ...w, day: w.date.slice(5) }));
  const hourly = data.hourly || [];
  const hasHourly = hourly.some((h) => h.count > 0);
  const outcomes = data.outcomes || {};
  const donut = OUTCOME_META.map((m) => ({ ...m, value: outcomes[m.key] || 0 }));
  const outcomeTotal = donut.reduce((a, d) => a + d.value, 0);
  const engine = data.engine || {};
  const org = data.org_name || 'FaceAttend';
  const recent = data.recent || [];
  const groups = data.groups || [];
  const canStart = role !== 'viewer';

  return (
    <div>
      {/* Hero */}
      <div className="relative mb-6 overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 bg-[length:200%_200%] p-6 text-white shadow-xl shadow-indigo-500/20 animate-gradient-shift sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 animate-float rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-52 w-52 animate-float rounded-full bg-fuchsia-300/20 blur-2xl [animation-delay:2s]" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
                <span className="relative flex h-2.5 w-2.5">
                  {engine.ready && <span className="absolute inline-flex h-full w-full animate-pulse-ring rounded-full bg-emerald-300" />}
                  <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${engine.ready ? 'bg-emerald-300' : 'bg-red-300'}`} />
                </span>
                {engine.ready ? 'Engine ready' : 'Engine offline'}
              </span>
              {engine.ready && (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur"><Cpu size={12} /> {engine.templates ?? 0} templates</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur"><ShieldCheck size={12} /> Liveness: {engine.liveness || 'heuristic'}</span>
                </>
              )}
            </div>
            <h1 className="truncate text-2xl font-bold tracking-tight sm:text-3xl">{greeting(now.getHours())} <Sparkles size={22} className="inline -translate-y-0.5 text-amber-200" /></h1>
            <p className="mt-1 text-white/80">{org} &middot; {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
            <div className="mt-3 flex items-end gap-3">
              <div className="text-4xl font-semibold tabular-nums tracking-tight sm:text-5xl">{now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
            </div>
          </div>
          {canStart && (
            <Link to="/attendance" className="group inline-flex animate-glow items-center gap-3 rounded-2xl bg-white px-7 py-4 text-lg font-semibold text-indigo-700 shadow-lg transition duration-200 hover:scale-105 hover:shadow-2xl active:scale-95">
              <ScanFace size={26} className="transition-transform duration-300 group-hover:rotate-12" /> Start attendance
            </Link>
          )}
        </div>
      </div>

      {error && <div className="mb-4"><ErrorBox message={`Refresh failed: ${error}`} onRetry={reload} /></div>}

      {/* KPIs */}
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Stat i={0} icon={Users} label="People" value={t.people ?? 0} grad="bg-gradient-to-br from-indigo-500 to-indigo-600" />
        <Stat i={1} icon={ScanFace} label="Enrolled" value={t.enrolled ?? 0} grad="bg-gradient-to-br from-violet-500 to-purple-600" />
        <Stat i={2} icon={UserCheck} label="Present" value={t.present ?? 0} grad="bg-gradient-to-br from-emerald-500 to-teal-600" />
        <Stat i={3} icon={Clock} label="Late" value={t.late ?? 0} grad="bg-gradient-to-br from-amber-400 to-orange-500" />
        <Stat i={4} icon={UserX} label="Absent" value={t.absent ?? 0} grad="bg-gradient-to-br from-red-500 to-rose-600" />
        <Stat i={5} icon={HelpCircle} label="Not marked" value={t.not_marked ?? 0} grad="bg-gradient-to-br from-slate-500 to-slate-600" />
      </div>

      {/* Gauge + week + outcomes */}
      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Panel i={2} title="Attendance rate" icon={Activity}>
          <RateRing value={data.attendance_rate} />
          <p className="mt-2 text-center text-xs text-slate-500">Present or late today out of active people</p>
        </Panel>

        <Panel i={3} title="Last 7 days" className="lg:col-span-2">
          {week.length === 0 ? <Empty title="No data yet" hint="Attendance history will appear here." /> : (
            <div style={{ width: '100%', height: 240 }}>
              <ResponsiveContainer>
                <BarChart data={week} barCategoryGap="22%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(99,102,241,.06)' }} contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }} />
                  <Legend iconType="circle" />
                  <Bar dataKey="present" stackId="a" fill="#10b981" name="Present" isAnimationActive={anim} animationDuration={900} />
                  <Bar dataKey="late" stackId="a" fill="#f59e0b" name="Late" isAnimationActive={anim} animationDuration={900} />
                  <Bar dataKey="absent" stackId="a" fill="#ef4444" name="Absent" radius={[6, 6, 0, 0]} isAnimationActive={anim} animationDuration={900} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Panel i={4} title="Check-ins by hour" className="lg:col-span-2">
          {!hasHourly ? <Empty title="No check-ins yet today" hint="The hourly curve fills in as people mark attendance." /> : (
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer>
                <AreaChart data={hourly}>
                  <defs>
                    <linearGradient id="hrGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366f1" stopOpacity={0.5} />
                      <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="hour" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }} />
                  <Area type="monotone" dataKey="count" name="Check-ins" stroke="#6366f1" strokeWidth={2.5} fill="url(#hrGrad)" isAnimationActive={anim} animationDuration={1200} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel i={5} title="Recognition outcomes" icon={ScanFace}>
          {outcomeTotal === 0 ? <Empty title="No scans yet today" /> : (
            <>
              <div className="relative mx-auto h-44 w-44">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={donut} dataKey="value" nameKey="label" innerRadius={52} outerRadius={78} paddingAngle={3} stroke="none" isAnimationActive={anim} animationDuration={1000}>
                      {donut.map((d) => <Cell key={d.key} fill={d.color} />)}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <div className="text-2xl font-bold tabular-nums text-slate-900"><CountNumber value={outcomeTotal} /></div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Scans</div>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-600">
                {donut.map((d) => (
                  <div key={d.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: d.color }} />{d.label} <b className="ml-auto text-slate-800">{d.value}</b></div>
                ))}
              </div>
            </>
          )}
        </Panel>
      </div>

      {/* Groups + recent */}
      <div className="grid gap-6 lg:grid-cols-5">
        <Panel i={6} title="Groups today" className="lg:col-span-2">
          {groups.length === 0 ? <Empty title="No groups yet" hint="Create a group to start tracking." /> : (
            <div className="space-y-4">{groups.map((g, i) => <GroupBar key={g.id} g={g} i={i} />)}</div>
          )}
        </Panel>

        <Panel
          i={7}
          title="Recent activity"
          className="lg:col-span-3"
          right={
            <span className="flex items-center gap-3 text-xs text-slate-500">
              <span className="hidden items-center gap-1 sm:flex"><Database size={13} /> Backup: {data.last_backup ? fmtDateTime(data.last_backup) : 'never'}</span>
              <button onClick={reload} className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600" aria-label="Refresh" title="Refresh now">
                <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              </button>
            </span>
          }
        >
          {recent.length === 0 ? <Empty title="No entries yet today" hint="Start attendance to see activity here." /> : (
            <ul className="divide-y divide-slate-100">
              {recent.map((r, i) => (
                <li key={r.id} style={delay(i)} className="flex animate-slide-in items-center gap-3 py-2.5 transition-colors hover:bg-slate-50">
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-xs font-semibold text-white ${avGrad(r.person_name)}`}>{initials(r.person_name)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-slate-800">{r.person_name} <span className="text-xs font-normal text-slate-400">{r.person_code}</span></div>
                    <div className="truncate text-xs text-slate-500">{r.group_name || '—'} &middot; <span className="capitalize">{r.method}</span></div>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    <div>In {fmtTime(r.check_in_at)}</div>
                    {r.check_out_at && <div>Out {fmtTime(r.check_out_at)}</div>}
                  </div>
                  <Badge className={STATUS_STYLE[r.status] || STATUS_STYLE.unscheduled}>{r.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
