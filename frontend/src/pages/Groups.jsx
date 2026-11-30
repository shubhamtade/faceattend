import { useState } from 'react';
import { Plus, Pencil, Trash2, X, Users } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../toast.jsx';
import { useFetch, WEEKDAYS } from '../utils.js';
import { Spinner, Empty, ErrorBox, PageHeader, Modal, Field, Badge } from '../ui.jsx';

const DEFAULT_RULES = {
  grace_min: 10, cooldown_sec: 120, half_day_after_min: 120, checkout_min_gap_min: 30,
  window_before_min: 15, window_after_min: 30, strict: false,
};
const RULE_FIELDS = [
  ['grace_min', 'Grace (min)'], ['cooldown_sec', 'Cooldown (sec)'], ['half_day_after_min', 'Half-day after (min)'],
  ['checkout_min_gap_min', 'Min gap to check-out (min)'], ['window_before_min', 'Window before (min)'], ['window_after_min', 'Window after (min)'],
];

function GroupForm({ group, onSaved, onClose }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: group?.name || '', type: group?.type || 'class', mode: group?.mode || 'class',
    rules: { ...DEFAULT_RULES, ...(group?.rules || {}) },
    schedules: (group?.schedules || []).map((s) => ({ ...s })),
  });
  const [busy, setBusy] = useState(false);

  const setRule = (k, v) => setF({ ...f, rules: { ...f.rules, [k]: v } });
  const setSched = (i, k, v) => setF({ ...f, schedules: f.schedules.map((s, j) => (j === i ? { ...s, [k]: v } : s)) });
  const addSched = () => setF({ ...f, schedules: [...f.schedules, { weekday: 0, start: '09:00', end: '10:00', label: '' }] });
  const delSched = (i) => setF({ ...f, schedules: f.schedules.filter((_, j) => j !== i) });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      name: f.name, type: f.type, mode: f.mode,
      rules: Object.fromEntries(Object.entries(f.rules).map(([k, v]) => [k, k === 'strict' ? !!v : Number(v)])),
      schedules: f.schedules.map((s) => ({ ...s, weekday: Number(s.weekday) })),
    };
    try {
      if (group) await api.patch(`/groups/${group.id}`, body); else await api.post('/groups', body);
      toast.success('Group saved');
      onSaved();
    } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" className="sm:col-span-3"><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Type">
          <select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            <option value="class">Class</option><option value="department">Department</option>
          </select>
        </Field>
        <Field label="Mode" className="sm:col-span-2">
          <select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
            <option value="class">Class (period-based)</option><option value="shift">Shift (check-in/out)</option><option value="event">Event</option>
          </select>
        </Field>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold">Rules</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {RULE_FIELDS.map(([k, label]) => (
            <Field key={k} label={label}><input className="input" type="number" min="0" value={f.rules[k]} onChange={(e) => setRule(k, e.target.value)} /></Field>
          ))}
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.rules.strict} onChange={(e) => setRule('strict', e.target.checked)} /> Strict mode (reject outside a scheduled session)</label>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Weekly schedule</h3>
          <button type="button" className="btn-secondary" onClick={addSched}><Plus size={14} /> Add row</button>
        </div>
        {f.schedules.length === 0 ? <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-400">No schedule rows. Add one to define sessions.</div> : (
          <div className="space-y-2">
            {f.schedules.map((s, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[130px_100px_100px_1fr_auto]">
                <select className="input" value={s.weekday} onChange={(e) => setSched(i, 'weekday', e.target.value)}>
                  {WEEKDAYS.map((d, n) => <option key={d} value={n}>{d}</option>)}
                </select>
                <input className="input" type="time" value={s.start} onChange={(e) => setSched(i, 'start', e.target.value)} />
                <input className="input" type="time" value={s.end} onChange={(e) => setSched(i, 'end', e.target.value)} />
                <input className="input" placeholder="Label" value={s.label || ''} onChange={(e) => setSched(i, 'label', e.target.value)} />
                <button type="button" className="btn-ghost p-2 text-red-600" onClick={() => delSched(i)} aria-label="Remove"><X size={16} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save group'}</button>
      </div>
    </form>
  );
}

export default function Groups() {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch(() => api.get('/groups'));
  const [modal, setModal] = useState(null);

  const remove = async (g) => {
    if (!window.confirm(`Delete group "${g.name}"?`)) return;
    try { await api.del(`/groups/${g.id}`); toast.success('Group deleted'); reload(); } catch (ex) { toast.error(ex); }
  };

  return (
    <div>
      <PageHeader title="Groups" subtitle="Classes, departments, shifts and their schedules">
        <button className="btn-primary" onClick={() => setModal({})}><Plus size={16} /> New group</button>
      </PageHeader>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner label="Loading groups…" /> : (data || []).length === 0 ? (
        <div className="card"><Empty title="No groups yet" hint="Create your first class or department." /></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((g) => (
            <div key={g.id} className="card p-4">
              <div className="mb-2 flex items-start justify-between">
                <div>
                  <h3 className="font-semibold">{g.name}</h3>
                  <div className="mt-1 flex gap-1.5">
                    <Badge className="bg-indigo-100 text-indigo-700 capitalize">{g.mode}</Badge>
                    <Badge className="bg-slate-100 text-slate-600 capitalize">{g.type}</Badge>
                  </div>
                </div>
                <div className="flex">
                  <button className="btn-ghost p-2" onClick={() => setModal(g)} aria-label="Edit"><Pencil size={16} /></button>
                  <button className="btn-ghost p-2 text-red-600" onClick={() => remove(g)} aria-label="Delete"><Trash2 size={16} /></button>
                </div>
              </div>
              <div className="flex items-center gap-1 text-sm text-slate-500"><Users size={14} /> {g.people_count ?? 0} people</div>
              <div className="mt-1 text-xs text-slate-400">{(g.schedules || []).length} schedule rows · grace {g.rules?.grace_min ?? '-'} min · cooldown {g.rules?.cooldown_sec ?? '-'}s</div>
            </div>
          ))}
        </div>
      )}
      {modal && (
        <Modal title={modal.id ? 'Edit group' : 'New group'} wide onClose={() => setModal(null)}>
          <GroupForm group={modal.id ? modal : null} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />
        </Modal>
      )}
    </div>
  );
}
