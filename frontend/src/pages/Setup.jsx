import { useState } from 'react';
import { ScanFace, Loader2 } from 'lucide-react';
import { api, setToken } from '../api.js';
import { DEFAULT_CONSENT, TIMEZONES } from '../utils.js';
import { Field } from '../ui.jsx';

export default function Setup({ onDone }) {
  const [f, setF] = useState({
    org_name: '', timezone: 'Asia/Kolkata',
    admin_name: '', admin_username: 'admin', admin_password: '', confirm: '',
    consent_text: DEFAULT_CONSENT, group_name: '', group_mode: 'class',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (f.admin_password.length < 6) return setErr('Password must be at least 6 characters.');
    if (f.admin_password !== f.confirm) return setErr('Passwords do not match.');
    setBusy(true);
    try {
      const body = {
        org_name: f.org_name.trim(),
        timezone: f.timezone,
        admin_name: f.admin_name.trim(),
        admin_username: f.admin_username.trim(),
        admin_password: f.admin_password,
        consent_text: f.consent_text.replace('{{organisation}}', f.org_name.trim() || 'the organisation'),
      };
      if (f.group_name.trim()) body.first_group = { name: f.group_name.trim(), mode: f.group_mode };
      await api.post('/setup', body);
      try {
        const res = await api.post('/auth/login', { username: body.admin_username, password: body.admin_password });
        setToken(res.token);
      } catch { /* user can sign in manually */ }
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Setup failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 p-4 sm:p-8">
      <form onSubmit={submit} className="card mx-auto w-full max-w-2xl p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white"><ScanFace size={26} /></div>
          <div>
            <h1 className="text-2xl font-bold">Welcome to FaceAttend</h1>
            <p className="text-sm text-slate-500">First-run setup. This only takes a minute.</p>
          </div>
        </div>

        <h2 className="mb-3 text-sm font-semibold text-indigo-700">1. Organisation</h2>
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <Field label="Organisation name"><input className="input" required value={f.org_name} onChange={set('org_name')} placeholder="Greenfield School" /></Field>
          <Field label="Timezone">
            <select className="input" value={f.timezone} onChange={set('timezone')}>
              {TIMEZONES.map((z) => <option key={z}>{z}</option>)}
            </select>
          </Field>
        </div>

        <h2 className="mb-3 text-sm font-semibold text-indigo-700">2. Administrator account</h2>
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <Field label="Full name"><input className="input" required value={f.admin_name} onChange={set('admin_name')} /></Field>
          <Field label="Username"><input className="input" required value={f.admin_username} onChange={set('admin_username')} /></Field>
          <Field label="Password"><input className="input" type="password" required value={f.admin_password} onChange={set('admin_password')} /></Field>
          <Field label="Confirm password"><input className="input" type="password" required value={f.confirm} onChange={set('confirm')} /></Field>
        </div>

        <h2 className="mb-3 text-sm font-semibold text-indigo-700">3. Consent text</h2>
        <Field label="Shown to people before face enrollment" className="mb-6">
          <textarea className="input h-36" required value={f.consent_text} onChange={set('consent_text')} />
        </Field>

        <h2 className="mb-3 text-sm font-semibold text-indigo-700">4. First group (optional)</h2>
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <Field label="Group name"><input className="input" value={f.group_name} onChange={set('group_name')} placeholder="Class 10B" /></Field>
          <Field label="Mode">
            <select className="input" value={f.group_mode} onChange={set('group_mode')}>
              <option value="class">Class (periods)</option>
              <option value="shift">Shift (check-in / check-out)</option>
              <option value="event">Event</option>
            </select>
          </Field>
        </div>

        {err && <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <button className="btn-primary w-full py-2.5" disabled={busy}>
          {busy && <Loader2 size={16} className="animate-spin" />} Finish setup
        </button>
      </form>
    </div>
  );
}
