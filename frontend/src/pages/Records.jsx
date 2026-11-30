import { useState } from 'react';
import { Plus, Pencil, CalendarCheck } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../toast.jsx';
import { useFetch, todayStr, fmtTime, STATUS_STYLE } from '../utils.js';
import { Spinner, Empty, ErrorBox, PageHeader, Modal, Field, Table, Badge } from '../ui.jsx';

const STATUSES = ['present', 'late', 'half_day', 'absent', 'leave'];

function ManualModal({ onClose, onSaved, groups, defaultDate }) {
  const toast = useToast();
  const [date, setDate] = useState(defaultDate);
  const [groupId, setGroupId] = useState('');
  const [personId, setPersonId] = useState('');
  const [status, setStatus] = useState('present');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const people = useFetch(() => api.get('/people', { group_id: groupId }), [groupId]);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/attendance/manual', { person_id: personId, date, status, reason });
      toast.success('Attendance marked');
      onSaved();
    } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };
  return (
    <Modal title="Manual mark" onClose={onClose}>
      <form onSubmit={save} className="grid gap-4">
        <Field label="Date"><input className="input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Group">
          <select className="input" value={groupId} onChange={(e) => { setGroupId(e.target.value); setPersonId(''); }}>
            <option value="">All groups</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </Field>
        <Field label="Person">
          <select className="input" required value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="">Select person…</option>
            {(people.data || []).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
          </select>
        </Field>
        <Field label="Status">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
        </Field>
        <Field label="Reason (required)"><input className="input" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Camera was offline" /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

function CorrectModal({ record, onClose, onSaved }) {
  const toast = useToast();
  const [status, setStatus] = useState(record.status);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    if (!reason.trim()) return toast.error('A reason is required');
    setBusy(true);
    try { await api.patch(`/attendance/${record.id}`, { status, reason }); toast.success('Record corrected'); onSaved(); } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Correct: ${record.person_name}`} onClose={onClose}>
      <form onSubmit={save} className="grid gap-4">
        <Field label="Status">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>{[...STATUSES, 'unscheduled'].map((s) => <option key={s}>{s}</option>)}</select>
        </Field>
        <Field label="Reason (required)"><input className="input" required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>Save correction</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Records() {
  const toast = useToast();
  const [date, setDate] = useState(todayStr());
  const [groupId, setGroupId] = useState('');
  const [modal, setModal] = useState(null);
  const groupsQ = useFetch(() => api.get('/groups'));
  const { data, loading, error, reload } = useFetch(() => api.get('/attendance', { date, group_id: groupId }), [date, groupId]);
  const groups = groupsQ.data || [];

  const closeDay = async () => {
    if (!window.confirm(`Close ${date}? Everyone without a record will be marked absent.`)) return;
    try {
      const r = await api.post('/attendance/close-day', { date, group_id: groupId || undefined });
      toast.success(`${r.absent_marked} marked absent`);
      reload();
    } catch (ex) { toast.error(ex); }
  };

  return (
    <div>
      <PageHeader title="Attendance records" subtitle="Review, mark manually and correct records">
        <button className="btn-secondary" onClick={closeDay}><CalendarCheck size={16} /> Close day</button>
        <button className="btn-primary" onClick={() => setModal({ type: 'manual' })}><Plus size={16} /> Manual mark</button>
      </PageHeader>
      <div className="card mb-4 flex flex-wrap gap-3 p-3">
        <input className="input w-auto" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <select className="input w-auto" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">All groups</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner label="Loading records…" /> : (data || []).length === 0 ? (
        <div className="card"><Empty title="No records for this day" hint="Records appear here as people are marked." /></div>
      ) : (
        <Table head={['Person', 'Group', 'Session', 'Check-in', 'Check-out', 'Status', 'Method', '']}>
          {data.map((r) => (
            <tr key={r.id}>
              <td className="td font-medium">{r.person_name} <span className="text-xs text-slate-400">{r.person_code}</span></td>
              <td className="td">{r.group_name}</td>
              <td className="td">{r.session_label || '—'}</td>
              <td className="td">{fmtTime(r.check_in_at)}</td>
              <td className="td">{fmtTime(r.check_out_at)}</td>
              <td className="td"><Badge className={STATUS_STYLE[r.status] || STATUS_STYLE.unscheduled}>{r.status}</Badge></td>
              <td className="td capitalize">{r.method}</td>
              <td className="td"><button className="btn-ghost p-2" onClick={() => setModal({ type: 'fix', record: r })} aria-label="Correct"><Pencil size={16} /></button></td>
            </tr>
          ))}
        </Table>
      )}
      {modal?.type === 'manual' && <ManualModal groups={groups} defaultDate={date} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal?.type === 'fix' && <CorrectModal record={modal.record} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
    </div>
  );
}
