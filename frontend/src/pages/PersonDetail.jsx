import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, ShieldOff, Camera, Square, FlaskConical, Trash2, AlertTriangle, CheckCircle2, CameraOff } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../toast.jsx';
import { useCamera } from '../Camera.jsx';
import { useFetch, fmtDateTime } from '../utils.js';
import { Spinner, ErrorBox, PageHeader, Avatar, Field } from '../ui.jsx';
import { PersonForm } from './People.jsx';

const POSES = [
  { key: 'straight', text: 'Look straight at the camera', arrow: '●' },
  { key: 'left', text: 'Turn your head slightly to the left', arrow: '←' },
  { key: 'right', text: 'Turn your head slightly to the right', arrow: '→' },
  { key: 'up', text: 'Tilt your chin slightly up', arrow: '↑' },
  { key: 'down', text: 'Tilt your chin slightly down', arrow: '↓' },
];

function ProgressRing({ value, max, size = 72 }) {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, max ? value / max : 0);
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} stroke="#e2e8f0" strokeWidth="6" fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke="#4f46e5" strokeWidth="6" fill="none" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - pct)} style={{ transition: 'stroke-dashoffset .4s' }} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" className="rotate-90 fill-slate-800 text-sm font-bold" style={{ transformOrigin: 'center' }}>{value}/{max}</text>
    </svg>
  );
}

function Enrollment({ person, onChanged }) {
  const toast = useToast();
  const { videoRef, error: camError, ready, capture } = useCamera('', true);
  const [running, setRunning] = useState(false);
  const [count, setCount] = useState(person.sample_count || 0);
  const [target, setTarget] = useState(8);
  const [hint, setHint] = useState('');
  const [finished, setFinished] = useState(null);
  const [testing, setTesting] = useState(false);
  const [testRes, setTestRes] = useState(null);
  const runRef = useRef(false);

  const stop = useCallback(() => { runRef.current = false; setRunning(false); }, []);
  useEffect(() => () => { runRef.current = false; }, []);

  const start = async () => {
    setFinished(null);
    setCount(0);
    setTestRes(null);
    runRef.current = true;
    setRunning(true);
    let n = 0;
    let tgt = 8;
    while (runRef.current) {
      const img = capture(640, 0.8);
      if (img) {
        try {
          const r = await api.post(`/people/${person.id}/enroll/sample`, { image: img });
          n = r.sample_count;
          tgt = r.target || tgt;
          setCount(n);
          setTarget(tgt);
          setHint(r.accepted ? '' : (r.hint || r.reason || 'Sample rejected'));
          if (r.accepted && r.hint) setHint(r.hint);
          if (n >= tgt) break;
        } catch (ex) {
          toast.error(ex);
          runRef.current = false;
          break;
        }
      }
      await new Promise((res) => setTimeout(res, 700));
    }
    const completed = runRef.current && n >= tgt;
    stop();
    if (completed) {
      try {
        const fin = await api.post(`/people/${person.id}/enroll/finish`);
        setFinished(fin);
        toast.success('Enrollment complete');
        onChanged();
      } catch (ex) { toast.error(ex); }
    }
  };

  const test = async () => {
    const img = capture(640, 0.8);
    if (!img) return toast.error('Camera is not ready');
    setTesting(true);
    try { setTestRes(await api.post(`/people/${person.id}/test`, { image: img })); } catch (ex) { toast.error(ex); } finally { setTesting(false); }
  };

  const deleteFace = async () => {
    if (!window.confirm('Delete all face data for this person?')) return;
    try { await api.del(`/people/${person.id}/face`); toast.success('Face data deleted'); setCount(0); setFinished(null); onChanged(); } catch (ex) { toast.error(ex); }
  };

  const pose = POSES[count % POSES.length];

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Face enrollment</h2>
        <ProgressRing value={count} max={target} />
      </div>
      {!person.has_consent && (
        <div className="mb-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"><AlertTriangle size={16} /> Record consent before enrolling a face.</div>
      )}
      <div className="relative mx-auto aspect-[4/3] w-full max-w-md overflow-hidden rounded-xl bg-black">
        <video ref={videoRef} muted playsInline className="h-full w-full -scale-x-100 object-cover" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
          <ellipse cx="50" cy="50" rx="24" ry="36" fill="none" stroke={running ? '#34d399' : '#ffffff'} strokeWidth="0.8" strokeDasharray="3 2" />
        </svg>
        {running && <div className="absolute inset-x-0 bottom-0 bg-black/60 p-2 text-center text-white"><span className="mr-2 text-2xl">{pose.arrow}</span>{pose.text}</div>}
        {camError && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900 p-4 text-center text-sm text-slate-200"><CameraOff size={32} />{camError}</div>}
        {!ready && !camError && <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-300">Starting camera…</div>}
      </div>
      {hint && <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-center text-sm text-amber-800">{hint}</div>}

      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {!running
          ? <button className="btn-primary" disabled={!person.has_consent || !ready} onClick={start}><Camera size={16} /> {person.enrolled ? 'Re-enroll face' : 'Start capture'}</button>
          : <button className="btn-danger" onClick={stop}><Square size={16} /> Stop</button>}
        <button className="btn-secondary" disabled={!person.enrolled || !ready || testing || running} onClick={test}><FlaskConical size={16} /> {testing ? 'Testing…' : 'Test recognition'}</button>
        <button className="btn-secondary text-red-600" disabled={!person.enrolled && !person.sample_count} onClick={deleteFace}><Trash2 size={16} /> Delete face data</button>
      </div>

      {finished && (
        <div className="mt-4 space-y-2">
          <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CheckCircle2 size={16} /> Enrolled with {finished.sample_count} samples.</div>
          {finished.duplicate_of && (
            <div className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
              <AlertTriangle size={16} /> Warning: this face looks like <b>{finished.duplicate_of.name}</b> (similarity {Number(finished.duplicate_of.score).toFixed(2)}). Check for a duplicate person.
            </div>
          )}
        </div>
      )}
      {testRes && (
        <div className={`mt-4 rounded-lg px-3 py-2 text-sm ${testRes.match ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
          {testRes.match ? 'Match' : 'No match'} · score {Number(testRes.score).toFixed(2)}
          {testRes.matched_person && ` · ${testRes.matched_person.name}`}
          {testRes.hint && ` · ${testRes.hint}`}
        </div>
      )}
    </div>
  );
}

function Consent({ person, org, onChanged }) {
  const toast = useToast();
  const [agree, setAgree] = useState(false);
  const [signer, setSigner] = useState(person.name);
  const [by, setBy] = useState('self');
  const [busy, setBusy] = useState(false);

  const give = async () => {
    setBusy(true);
    try { await api.post(`/people/${person.id}/consent`, { signer_name: signer, given_by: by }); toast.success('Consent recorded'); onChanged(); } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };
  const withdraw = async () => {
    if (!window.confirm('Withdraw consent? This also deletes the face data.')) return;
    try { await api.del(`/people/${person.id}/consent`); toast.success('Consent withdrawn'); onChanged(); } catch (ex) { toast.error(ex); }
  };

  return (
    <div className="card p-5">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        {person.has_consent ? <ShieldCheck size={18} className="text-emerald-600" /> : <ShieldOff size={18} className="text-slate-400" />} Consent
      </h2>
      {person.has_consent && person.consent ? (
        <div className="space-y-2 text-sm">
          <div className="rounded-lg bg-emerald-50 p-3 text-emerald-800">
            Given by <b>{person.consent.signer_name}</b> ({person.consent.given_by}) on {fmtDateTime(person.consent.given_at)} · text v{person.consent.text_version}
          </div>
          <button className="btn-secondary text-red-600" onClick={withdraw}>Withdraw consent</button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">{org ? org.consent_text : '…'}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Signer name"><input className="input" value={signer} onChange={(e) => setSigner(e.target.value)} /></Field>
            <Field label="Given by">
              <select className="input" value={by} onChange={(e) => setBy(e.target.value)}>
                <option value="self">Self</option><option value="guardian">Parent / guardian</option>
              </select>
            </Field>
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> The text above has been read and the person agrees to face enrollment.</label>
          <button className="btn-primary" disabled={!agree || !signer.trim() || busy} onClick={give}>Record consent</button>
        </div>
      )}
    </div>
  );
}

export default function PersonDetail() {
  const { id } = useParams();
  const { data: person, loading, error, reload } = useFetch(() => api.get(`/people/${id}`), [id]);
  const groupsQ = useFetch(() => api.get('/groups'));
  const orgQ = useFetch(() => api.get('/org'));

  if (loading && !person) return <Spinner label="Loading…" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!person) return null;

  return (
    <div>
      <Link to="/people" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-indigo-600"><ArrowLeft size={14} /> People</Link>
      <PageHeader title={person.name} subtitle={`${person.code} · ${person.group_name || 'No group'}`}>
        <Avatar src={person.thumbnail} name={person.name} size={48} />
      </PageHeader>
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <div className="card p-5">
            <h2 className="mb-3 font-semibold">Details</h2>
            <PersonForm person={person} groups={groupsQ.data || []} onSaved={() => reload()} />
          </div>
          <Consent person={person} org={orgQ.data} onChanged={reload} />
        </div>
        <Enrollment person={person} onChanged={reload} key={person.id} />
      </div>
    </div>
  );
}
