import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Download, Upload, Loader2, Zap, List, CheckCircle2, XCircle } from 'lucide-react';
import { api, downloadPost } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useLang } from '../i18n.js';
import { useToast } from '../toast.jsx';
import { useFetch, fmtDateTime, TIMEZONES } from '../utils.js';
import { Spinner, ErrorBox, PageHeader, Tabs, Modal, Field, Table, Badge, Empty } from '../ui.jsx';

const PRESETS = {
  strict: { match_threshold: 0.48, second_best_gap: 0.07, vote_window: 5, vote_needed: 4, liveness_threshold: 0.6 },
  balanced: { match_threshold: 0.42, second_best_gap: 0.05, vote_window: 5, vote_needed: 3, liveness_threshold: 0.5 },
  lenient: { match_threshold: 0.38, second_best_gap: 0.03, vote_window: 5, vote_needed: 2, liveness_threshold: 0.4 },
};

function RecognitionTab({ canEdit }) {
  const toast = useToast();
  const { setLang } = useLang();
  const { data, loading, error, reload } = useFetch(() => api.get('/settings'));
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setF(data); }, [data]);

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading || !f) return <Spinner />;

  const num = (k, step = 0.01) => (
    <input className="input" type="number" step={step} disabled={!canEdit} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value === '' ? '' : Number(e.target.value) })} />
  );
  const applyPreset = (p) => setF({ ...f, preset: p, ...PRESETS[p] });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await api.put('/settings', f);
      setF(saved);
      if (saved.language) setLang(saved.language);
      toast.success('Settings saved');
    } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} className="card max-w-3xl space-y-5 p-5">
      <div>
        <span className="label">Preset</span>
        <div className="flex gap-2">
          {Object.keys(PRESETS).map((p) => (
            <button key={p} type="button" disabled={!canEdit} onClick={() => applyPreset(p)}
              className={`rounded-lg border px-4 py-2 text-sm font-medium capitalize ${f.preset === p ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}>{p}</button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label="Match threshold">{num('match_threshold')}</Field>
        <Field label="Second-best gap">{num('second_best_gap')}</Field>
        <Field label="Vote window">{num('vote_window', 1)}</Field>
        <Field label="Votes needed">{num('vote_needed', 1)}</Field>
        <Field label="Min face (px)">{num('min_face_px', 1)}</Field>
        <Field label="Detection score">{num('det_score')}</Field>
        <Field label="Liveness threshold">{num('liveness_threshold')}</Field>
        <Field label="Cooldown (sec)">{num('cooldown_sec', 1)}</Field>
        <Field label="Blur minimum">{num('blur_min', 1)}</Field>
      </div>
      <div className="flex flex-wrap gap-6 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={!!f.liveness_enabled} onChange={(e) => setF({ ...f, liveness_enabled: e.target.checked })} /> Liveness (anti-spoof) enabled</label>
        <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={!!f.save_unknown} onChange={(e) => setF({ ...f, save_unknown: e.target.checked })} /> Save snapshots of unknown faces</label>
      </div>
      <Field label="Language" className="max-w-xs">
        <select className="input" disabled={!canEdit} value={f.language || 'en'} onChange={(e) => setF({ ...f, language: e.target.value })}>
          <option value="en">English</option><option value="hi">हिन्दी (Hindi)</option>
        </select>
      </Field>
      {canEdit && <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>}
    </form>
  );
}

function OrgTab({ canEdit }) {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch(() => api.get('/org'));
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setF(data); }, [data]);
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading || !f) return <Spinner />;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await api.put('/org', { name: f.name, timezone: f.timezone, consent_text: f.consent_text });
      setF(saved);
      toast.success('Organisation saved');
    } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };
  const zones = TIMEZONES.includes(f.timezone) ? TIMEZONES : [f.timezone, ...TIMEZONES];
  return (
    <form onSubmit={save} className="card max-w-3xl space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Organisation name"><input className="input" disabled={!canEdit} value={f.name || ''} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Timezone">
          <select className="input" disabled={!canEdit} value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })}>{zones.map((z) => <option key={z}>{z}</option>)}</select>
        </Field>
      </div>
      <Field label={`Consent text (version ${f.consent_version ?? 1})`} hint="Changing the text creates a new version.">
        <textarea className="input h-44" disabled={!canEdit} value={f.consent_text || ''} onChange={(e) => setF({ ...f, consent_text: e.target.value })} />
      </Field>
      {canEdit && <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>}
    </form>
  );
}

function UserModal({ user, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ name: user?.name || '', username: user?.username || '', password: '', role: user?.role || 'operator', active: user ? user.active : true });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (user) {
        const body = { name: f.name, role: f.role, active: f.active };
        if (f.password) body.password = f.password;
        await api.patch(`/users/${user.id}`, body);
      } else {
        await api.post('/users', { name: f.name, username: f.username, password: f.password, role: f.role });
      }
      toast.success('User saved');
      onSaved();
    } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };
  return (
    <Modal title={user ? 'Edit user' : 'Add user'} onClose={onClose}>
      <form onSubmit={save} className="grid gap-4">
        <Field label="Name"><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Username"><input className="input" required disabled={!!user} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
        <Field label={user ? 'New password (leave blank to keep)' : 'Password'}><input className="input" type="password" required={!user} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <Field label="Role">
          <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            <option value="admin">Admin</option><option value="operator">Operator</option><option value="viewer">Viewer</option>
          </select>
        </Field>
        {user && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

function UsersTab() {
  const toast = useToast();
  const { user: me } = useAuth();
  const { data, loading, error, reload } = useFetch(() => api.get('/users'));
  const [modal, setModal] = useState(null);
  const remove = async (u) => {
    if (!window.confirm(`Delete user ${u.username}?`)) return;
    try { await api.del(`/users/${u.id}`); toast.success('User deleted'); reload(); } catch (ex) { toast.error(ex); }
  };
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading && !data) return <Spinner />;
  return (
    <div>
      <div className="mb-3 flex justify-end"><button className="btn-primary" onClick={() => setModal({})}><Plus size={16} /> Add user</button></div>
      <Table head={['Name', 'Username', 'Role', 'Active', 'Last login', '']}>
        {(data || []).map((u) => (
          <tr key={u.id}>
            <td className="td font-medium">{u.name}</td><td className="td">{u.username}</td>
            <td className="td"><Badge className="bg-indigo-100 text-indigo-700 capitalize">{u.role}</Badge></td>
            <td className="td">{u.active ? <CheckCircle2 size={18} className="text-emerald-500" /> : <XCircle size={18} className="text-slate-300" />}</td>
            <td className="td">{fmtDateTime(u.last_login)}</td>
            <td className="td"><div className="flex justify-end gap-1">
              <button className="btn-ghost p-2" onClick={() => setModal(u)}><Pencil size={16} /></button>
              {u.id !== me.id && <button className="btn-ghost p-2 text-red-600" onClick={() => remove(u)}><Trash2 size={16} /></button>}
            </div></td>
          </tr>
        ))}
      </Table>
      {modal && <UserModal user={modal.id ? modal : null} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
    </div>
  );
}

function BackupTab() {
  const toast = useToast();
  const [pass, setPass] = useState('');
  const [rpass, setRpass] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [rbusy, setRbusy] = useState(false);

  const backup = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await downloadPost('/backup', { passphrase: pass }, 'faceattend-backup.fab'); toast.success('Backup downloaded'); } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };
  const restore = async (e) => {
    e.preventDefault();
    if (!window.confirm('Restoring replaces current data. Continue?')) return;
    setRbusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('passphrase', rpass);
      const r = await api.upload('/restore', fd);
      const summary = Object.entries(r.restored || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
      toast.success(`Restored. ${summary}`);
    } catch (ex) { toast.error(ex); } finally { setRbusy(false); }
  };

  return (
    <div className="grid max-w-4xl gap-6 md:grid-cols-2">
      <form onSubmit={backup} className="card space-y-4 p-5">
        <h2 className="font-semibold">Create backup</h2>
        <p className="text-sm text-slate-500">Downloads an encrypted .fab file with all data. Keep the passphrase safe; it cannot be recovered.</p>
        <Field label="Passphrase"><input className="input" type="password" required minLength={6} value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
        <button className="btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Download backup</button>
      </form>
      <form onSubmit={restore} className="card space-y-4 p-5">
        <h2 className="font-semibold">Restore backup</h2>
        <p className="text-sm text-slate-500">Upload a .fab file and enter its passphrase.</p>
        <Field label="Backup file"><input className="input" type="file" accept=".fab" required onChange={(e) => setFile(e.target.files[0])} /></Field>
        <Field label="Passphrase"><input className="input" type="password" required value={rpass} onChange={(e) => setRpass(e.target.value)} /></Field>
        <button className="btn-danger" disabled={rbusy || !file}>{rbusy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} Restore</button>
      </form>
    </div>
  );
}

function AuditTab() {
  const { data, loading, error, reload } = useFetch(() => api.get('/audit', { limit: 200 }));
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading && !data) return <Spinner />;
  if (!data || data.length === 0) return <div className="card"><Empty title="No audit entries" /></div>;
  return (
    <Table head={['When', 'User', 'Action', 'Entity', 'Details']}>
      {data.map((a) => (
        <tr key={a.id}>
          <td className="td whitespace-nowrap">{fmtDateTime(a.at)}</td><td className="td">{a.user_name}</td>
          <td className="td font-medium">{a.action}</td><td className="td">{a.entity}{a.entity_id ? ` · ${String(a.entity_id).slice(0, 8)}` : ''}</td>
          <td className="td max-w-md break-words text-xs text-slate-500">{typeof a.details === 'string' ? a.details : JSON.stringify(a.details)}</td>
        </tr>
      ))}
    </Table>
  );
}

const PROVIDERS = [['nvidia', 'NVIDIA'], ['ollama', 'Ollama'], ['vllm', 'vLLM']];

function AITab() {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch(() => api.get('/ai/config'));
  const [f, setF] = useState(null);
  const [keys, setKeys] = useState({});
  const [models, setModels] = useState({});
  const [testRes, setTestRes] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { if (data) setF(data); }, [data]);
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading || !f) return <Spinner />;

  const setProv = (p, k, v) => setF({ ...f, providers: { ...f.providers, [p]: { ...f.providers[p], [k]: v } } });
  const buildBody = () => {
    const providers = {};
    PROVIDERS.forEach(([p]) => {
      const c = f.providers[p] || {};
      providers[p] = { base_url: c.base_url, model: c.model };
      if (keys[p]) providers[p].api_key = keys[p];
    });
    return { provider: f.provider, temperature: Number(f.temperature), max_tokens: Number(f.max_tokens), providers };
  };
  const save = async () => {
    const saved = await api.put('/ai/config', buildBody());
    setF(saved);
    setKeys({});
    return saved;
  };
  const onSave = async (e) => {
    e.preventDefault();
    setBusy('save');
    try { await save(); toast.success('AI configuration saved'); } catch (ex) { toast.error(ex); } finally { setBusy(''); }
  };
  const fetchModels = async (p) => {
    setBusy(`models-${p}`);
    try {
      await save();
      const r = await api.get('/ai/models', { provider: p });
      setModels({ ...models, [p]: r.models || [] });
      if (r.error) toast.error(r.error); else toast.success(`${(r.models || []).length} models found`);
    } catch (ex) { toast.error(ex); } finally { setBusy(''); }
  };
  const test = async () => {
    setBusy('test');
    setTestRes(null);
    try { await save(); setTestRes(await api.post('/ai/test', { provider: f.provider })); } catch (ex) { toast.error(ex); } finally { setBusy(''); }
  };

  return (
    <form onSubmit={onSave} className="max-w-4xl space-y-5">
      <div className="card p-5">
        <span className="label">Active provider</span>
        <div className="flex flex-wrap gap-3">
          {PROVIDERS.map(([p, label]) => (
            <label key={p} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium ${f.provider === p ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-300'}`}>
              <input type="radio" name="provider" checked={f.provider === p} onChange={() => setF({ ...f, provider: p })} /> {label}
            </label>
          ))}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Temperature"><input className="input" type="number" step="0.05" min="0" max="2" value={f.temperature} onChange={(e) => setF({ ...f, temperature: e.target.value })} /></Field>
          <Field label="Max tokens"><input className="input" type="number" step="64" min="64" value={f.max_tokens} onChange={(e) => setF({ ...f, max_tokens: e.target.value })} /></Field>
        </div>
      </div>

      {PROVIDERS.map(([p, label]) => {
        const c = f.providers[p] || {};
        return (
          <div key={p} className={`card p-5 ${f.provider === p ? 'ring-2 ring-indigo-200' : ''}`}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold">{label}</h3>
              {f.provider === p && <Badge className="bg-indigo-100 text-indigo-700">Active</Badge>}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Base URL"><input className="input" value={c.base_url || ''} onChange={(e) => setProv(p, 'base_url', e.target.value)} /></Field>
              <Field label="Model">
                <input className="input" list={`models-${p}`} value={c.model || ''} onChange={(e) => setProv(p, 'model', e.target.value)} />
                <datalist id={`models-${p}`}>{(models[p] || []).map((m) => <option key={m} value={m} />)}</datalist>
              </Field>
              <Field label="API key" className="sm:col-span-2">
                <input className="input" type="password" autoComplete="new-password" value={keys[p] || ''} placeholder={c.api_key_set ? '•••• saved' : 'Not set'} onChange={(e) => setKeys({ ...keys, [p]: e.target.value })} />
              </Field>
            </div>
            <div className="mt-3">
              <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => fetchModels(p)}>
                {busy === `models-${p}` ? <Loader2 size={16} className="animate-spin" /> : <List size={16} />} Fetch models
              </button>
              {models[p] && <span className="ml-3 text-xs text-slate-500">{models[p].length} models available in the Model field</span>}
            </div>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save configuration'}</button>
        <button type="button" className="btn-secondary" disabled={!!busy} onClick={test}>
          {busy === 'test' ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />} Test connection
        </button>
      </div>
      {testRes && (
        <div className={`card p-4 text-sm ${testRes.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'}`}>
          <div className="font-semibold">{testRes.ok ? 'Connection OK' : 'Connection failed'} · {testRes.latency_ms} ms</div>
          {testRes.reply && <div className="mt-1 whitespace-pre-wrap">{testRes.reply}</div>}
          {testRes.error && <div className="mt-1 whitespace-pre-wrap">{testRes.error}</div>}
        </div>
      )}
    </form>
  );
}

export default function Settings() {
  const { role } = useAuth();
  const isAdmin = role === 'admin';
  const tabs = [
    { key: 'recognition', label: 'Recognition' },
    { key: 'org', label: 'Organisation & consent' },
    ...(isAdmin ? [{ key: 'users', label: 'Users' }, { key: 'backup', label: 'Backup' }] : []),
    { key: 'audit', label: 'Audit log' },
    ...(isAdmin ? [{ key: 'ai', label: 'AI Models' }] : []),
  ];
  const [tab, setTab] = useState('recognition');
  return (
    <div>
      <PageHeader title="Settings" subtitle="Recognition, organisation, users, backups and AI" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'recognition' && <RecognitionTab canEdit={isAdmin} />}
      {tab === 'org' && <OrgTab canEdit={isAdmin} />}
      {tab === 'users' && isAdmin && <UsersTab />}
      {tab === 'backup' && isAdmin && <BackupTab />}
      {tab === 'audit' && <AuditTab />}
      {tab === 'ai' && isAdmin && <AITab />}
    </div>
  );
}
