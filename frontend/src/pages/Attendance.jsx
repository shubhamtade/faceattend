import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2, Clock, Info, LogOut, ShieldAlert, HelpCircle, Maximize, Minimize, Volume2, VolumeX, CameraOff, Wifi, WifiOff,
} from 'lucide-react';
import { api, wsUrl } from '../api.js';
import { useCamera } from '../Camera.jsx';
import { useT } from '../i18n.js';
import { useFetch, fmtTime } from '../utils.js';
import { Avatar } from '../ui.jsx';

const STATUS_CFG = {
  marked: { icon: CheckCircle2, card: 'bg-emerald-600', chip: 'bg-emerald-100 text-emerald-700', good: true },
  already: { icon: Info, card: 'bg-blue-600', chip: 'bg-blue-100 text-blue-700', good: true },
  late: { icon: Clock, card: 'bg-amber-500', chip: 'bg-amber-100 text-amber-700', good: true },
  checked_out: { icon: LogOut, card: 'bg-teal-600', chip: 'bg-teal-100 text-teal-700', good: true },
  spoof_suspected: { icon: ShieldAlert, card: 'bg-red-600', chip: 'bg-red-100 text-red-700', good: false },
  unknown: { icon: HelpCircle, card: 'bg-slate-600', chip: 'bg-slate-200 text-slate-700', good: false },
  no_session: { icon: HelpCircle, card: 'bg-slate-600', chip: 'bg-slate-200 text-slate-700', good: false },
  not_in_group: { icon: HelpCircle, card: 'bg-slate-600', chip: 'bg-slate-200 text-slate-700', good: false },
};
const BOX_COLOR = { matching: '#f59e0b', confirmed: '#10b981', unknown: '#94a3b8', spoof: '#ef4444' };

let audioCtx = null;
function beep(good) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = audioCtx;
    if (ctx.state === 'suspended') ctx.resume();
    const tone = (freq, start, dur) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + start);
      o.stop(ctx.currentTime + start + dur + 0.05);
    };
    if (good) { tone(660, 0, 0.14); tone(880, 0.12, 0.2); } else { tone(220, 0, 0.16); tone(220, 0.22, 0.16); }
  } catch { /* audio unavailable */ }
}

export default function Attendance() {
  const t = useT();
  const { data: groups } = useFetch(() => api.get('/groups'));
  const [groupId, setGroupId] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const { videoRef, devices, error: camError, ready, capture } = useCamera(deviceId);
  const [wsState, setWsState] = useState('connecting');
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [recent, setRecent] = useState([]);
  const [hint, setHint] = useState('');
  const [sound, setSound] = useState(true);
  const [kiosk, setKiosk] = useState(false);

  const wsRef = useRef(null);
  const canvasRef = useRef(null);
  const facesRef = useRef(null);
  const pendingRef = useRef(false);
  const soundRef = useRef(sound);
  const hideTimer = useRef(null);
  const stageRef = useRef(null);
  soundRef.current = sound;

  const draw = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const f = facesRef.current;
    if (!f || !f.width) return;
    // video is object-cover: compute the same scale/offset
    const scale = Math.max(w / f.width, h / f.height);
    const offX = (w - f.width * scale) / 2;
    const offY = (h - f.height * scale) / 2;
    (f.faces || []).forEach((face) => {
      const [x, y, bw, bh] = face.box;
      const px = x * scale + offX;
      const py = y * scale + offY;
      const pw = bw * scale;
      const ph = bh * scale;
      const mx = w - (px + pw); // mirror
      ctx.lineWidth = 4;
      ctx.strokeStyle = BOX_COLOR[face.state] || '#94a3b8';
      ctx.strokeRect(mx, py, pw, ph);
    });
  }, []);

  // WebSocket with auto reconnect
  useEffect(() => {
    let closed = false;
    let retry = null;
    const connect = () => {
      setWsState('connecting');
      const ws = new WebSocket(wsUrl('/ws/live', { group_id: groupId || undefined }));
      wsRef.current = ws;
      ws.onopen = () => { pendingRef.current = false; setWsState('open'); };
      ws.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.type === 'faces') {
          pendingRef.current = false;
          facesRef.current = m;
          setHint(m.hint || '');
          draw();
        } else if (m.type === 'result') {
          const cfg = STATUS_CFG[m.status];
          if (cfg && soundRef.current) beep(cfg.good);
          setResult(m);
          setShowResult(true);
          setRecent((r) => [m, ...r].slice(0, 10));
          clearTimeout(hideTimer.current);
          hideTimer.current = setTimeout(() => setShowResult(false), 3000);
        }
      };
      ws.onclose = () => {
        setWsState('closed');
        if (!closed) retry = setTimeout(connect, 2000);
      };
      ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      clearTimeout(hideTimer.current);
      if (wsRef.current) { wsRef.current.onclose = null; wsRef.current.close(); }
    };
  }, [groupId, draw]);

  // frame sender ~5 fps
  useEffect(() => {
    if (!ready) return undefined;
    let lastSent = 0;
    const id = setInterval(() => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (pendingRef.current && Date.now() - lastSent < 2000) return;
      const img = capture(640, 0.7);
      if (!img) return;
      pendingRef.current = true;
      lastSent = Date.now();
      try { ws.send(JSON.stringify({ type: 'frame', image: img })); } catch { pendingRef.current = false; }
    }, 200);
    return () => clearInterval(id);
  }, [ready, capture]);

  useEffect(() => {
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [draw]);

  // fullscreen kiosk
  const toggleKiosk = () => {
    if (!document.fullscreenElement) {
      (stageRef.current || document.documentElement).requestFullscreen?.().catch(() => {});
      setKiosk(true);
    } else {
      document.exitFullscreen?.();
      setKiosk(false);
    }
  };
  useEffect(() => {
    const h = () => setKiosk(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);

  const cfg = result ? STATUS_CFG[result.status] || STATUS_CFG.unknown : null;
  const Icon = cfg ? cfg.icon : HelpCircle;
  const statusText = result ? t(`status.${result.status}`) : '';
  const detail = result && (result.person ? result.message : (t(`msg.${result.status}`) !== `msg.${result.status}` ? t(`msg.${result.status}`) : result.message));

  return (
    <div ref={stageRef} className={kiosk ? 'min-h-screen bg-slate-950 p-4' : ''}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={`text-2xl font-bold ${kiosk ? 'text-white' : 'text-slate-900'}`}>{t('att.title')}</h1>
          <div className="mt-1 flex items-center gap-1.5 text-xs">
            {wsState === 'open'
              ? <><Wifi size={14} className="text-emerald-500" /><span className="text-emerald-600">{t('att.live')}</span></>
              : <><WifiOff size={14} className="text-amber-500" /><span className="text-amber-600">{t('att.connecting')}</span></>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input w-auto" value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label={t('att.group')}>
            <option value="">{t('att.allGroups')}</option>
            {(groups || []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          {devices.length > 1 && (
            <select className="input w-auto max-w-[200px]" value={deviceId} onChange={(e) => setDeviceId(e.target.value)} aria-label={t('att.camera')}>
              <option value="">{t('att.camera')}</option>
              {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
            </select>
          )}
          <button className="btn-secondary" onClick={() => setSound(!sound)} aria-label="Sound">{sound ? <Volume2 size={16} /> : <VolumeX size={16} />}</button>
          <button className="btn-secondary" onClick={toggleKiosk}>{kiosk ? <Minimize size={16} /> : <Maximize size={16} />} {kiosk ? t('att.exit') : t('att.kiosk')}</button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div>
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-lg">
            <video ref={videoRef} muted playsInline className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
            <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
            {camError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900 p-6 text-center text-slate-200">
                <CameraOff size={40} />
                <div className="font-medium">{camError}</div>
              </div>
            )}
            {!camError && !ready && <div className="absolute inset-0 flex items-center justify-center text-slate-300">Starting camera…</div>}
            <div className={`absolute inset-x-0 top-0 p-4 transition-opacity duration-500 ${showResult && result ? 'opacity-100' : 'opacity-0'}`}>
              {result && (
                <div className={`mx-auto flex max-w-2xl items-center gap-4 rounded-2xl p-4 text-white shadow-2xl ${cfg.card}`}>
                  {result.person
                    ? <Avatar src={result.person.thumbnail} name={result.person.name} size={72} />
                    : <Icon size={64} className="shrink-0" />}
                  <div className="min-w-0 flex-1">
                    {result.person ? (
                      <>
                        <div className="truncate font-bold leading-tight" style={{ fontSize: 40 }}>{result.person.name}</div>
                        <div className="text-sm opacity-90">{result.person.code}{result.person.group_name ? ` · ${result.person.group_name}` : ''}</div>
                      </>
                    ) : (
                      <div className="font-bold leading-tight" style={{ fontSize: 28 }}>{detail}</div>
                    )}
                    <div className="mt-1 flex items-center gap-2 font-semibold" style={{ fontSize: 28 }}>
                      {result.person && <Icon size={30} />}
                      <span>{statusText}</span>
                      {result.time && <span className="opacity-90">{fmtTime(result.time)}</span>}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className={`mt-3 rounded-xl px-4 py-3 text-center text-lg font-medium ${kiosk ? 'bg-slate-800 text-slate-100' : 'bg-white text-slate-700 shadow-sm border border-slate-200'}`}>
            {hint || t('att.waiting')}
          </div>
        </div>

        <div className="card p-4">
          <h2 className="mb-3 font-semibold">{t('att.recent')}</h2>
          {recent.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400">{t('att.noEntries')}</div>
          ) : (
            <ul className="space-y-2">
              {recent.map((r, i) => {
                const c = STATUS_CFG[r.status] || STATUS_CFG.unknown;
                const RI = c.icon;
                return (
                  <li key={`${r.time}-${i}`} className="flex items-center gap-3 rounded-lg border border-slate-100 p-2">
                    <Avatar src={r.person && r.person.thumbnail} name={r.person ? r.person.name : '?'} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{r.person ? r.person.name : t(`status.${r.status}`)}</div>
                      <div className="text-xs text-slate-400">{fmtTime(r.time)}</div>
                    </div>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${c.chip}`}><RI size={12} />{t(`status.${r.status}`)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
