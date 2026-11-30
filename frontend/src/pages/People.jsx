import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Upload, Search, Trash2, Pencil, CheckCircle2, XCircle } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../toast.jsx';
import { useFetch } from '../utils.js';
import { Spinner, Empty, ErrorBox, PageHeader, Modal, Field, Table, Avatar, Badge } from '../ui.jsx';

export function PersonForm({ person, groups, onSaved, onClose }) {
  const toast = useToast();
  const [f, setF] = useState({
    code: person?.code || '', name: person?.name || '', group_id: person?.group_id || (groups[0]?.id || ''),
    phone: person?.phone || '', email: person?.email || '', notes: person?.notes || '',
    active: person ? person.active : true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = person ? await api.patch(`/people/${person.id}`, f) : await api.post('/people', f);
      toast.success(person ? 'Person updated' : 'Person added');
      onSaved(saved);
    } catch (ex) { toast.error(ex); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <Field label="ID / Code"><input className="input" required value={f.code} onChange={set('code')} /></Field>
      <Field label="Full name"><input className="input" required value={f.name} onChange={set('name')} /></Field>
      <Field label="Group">
        <select className="input" required value={f.group_id} onChange={set('group_id')}>
          {groups.length === 0 && <option value="">No groups</option>}
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </Field>
      <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
      <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
      <Field label="Status">
        <select className="input" value={f.active ? '1' : '0'} onChange={(e) => setF({ ...f, active: e.target.value === '1' })}>
          <option value="1">Active</option><option value="0">Inactive</option>
        </select>
      </Field>
      <Field label="Notes" className="sm:col-span-2"><textarea className="input h-20" value={f.notes} onChange={set('notes')} /></Field>
      <div className="flex justify-end gap-2 sm:col-span-2">
        {onClose && <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>}
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  );
}

export default function People() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [groupId, setGroupId] = useState('');
  const [enrolled, setEnrolled] = useState('');
  const [modal, setModal] = useState(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => { const h = setTimeout(() => setDq(q), 300); return () => clearTimeout(h); }, [q]);

  const groupsQ = useFetch(() => api.get('/groups'));
  const { data, loading, error, reload } = useFetch(
    () => api.get('/people', { q: dq, group_id: groupId, enrolled }),
    [dq, groupId, enrolled]
  );
  const groups = groupsQ.data || [];

  const remove = async (p) => {
    if (!window.confirm(`Delete ${p.name}? This also removes their face data and cannot be undone.`)) return;
    try { await api.del(`/people/${p.id}`); toast.success('Person deleted'); reload(); } catch (ex) { toast.error(ex); }
  };

  const doImport = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.upload('/people/import', fd);
      toast.success(`Imported: ${r.created} created, ${r.skipped} skipped`);
      if (r.errors && r.errors.length) toast.error(r.errors.slice(0, 3).join('; '));
      reload();
    } catch (ex) { toast.error(ex); } finally { setImporting(false); }
  };

  return (
    <div>
      <PageHeader title="People" subtitle="Manage people and their face enrollment">
        <input ref={fileRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={doImport} />
        <button className="btn-secondary" disabled={importing} onClick={() => fileRef.current.click()}><Upload size={16} /> {importing ? 'Importing…' : 'Import CSV/XLSX'}</button>
        <button className="btn-primary" onClick={() => setModal({})}><Plus size={16} /> Add person</button>
      </PageHeader>

      <div className="card mb-4 flex flex-wrap gap-3 p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search size={16} className="absolute left-3 top-2.5 text-slate-400" />
          <input className="input pl-9" placeholder="Search name or code…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input w-auto" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">All groups</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select className="input w-auto" value={enrolled} onChange={(e) => setEnrolled(e.target.value)}>
          <option value="">Enrolled or not</option>
          <option value="true">Enrolled</option>
          <option value="false">Not enrolled</option>
        </select>
      </div>

      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner label="Loading people…" /> : (data || []).length === 0 ? (
        <div className="card"><Empty title="No people found" hint="Add a person or import a CSV/XLSX file (columns: code, name, group, phone, email)." /></div>
      ) : (
        <Table head={['Person', 'Code', 'Group', 'Enrollment', 'Consent', '']}>
          {data.map((p) => (
            <tr key={p.id} className="hover:bg-slate-50">
              <td className="td"><Link to={`/people/${p.id}`} className="flex items-center gap-3 font-medium text-slate-900 hover:text-indigo-600"><Avatar src={p.thumbnail} name={p.name} />{p.name}{!p.active && <Badge className="bg-slate-100 text-slate-500">inactive</Badge>}</Link></td>
              <td className="td">{p.code}</td>
              <td className="td">{p.group_name}</td>
              <td className="td">{p.enrolled
                ? <Badge className="bg-emerald-100 text-emerald-700">Enrolled · {p.sample_count}</Badge>
                : <Badge className="bg-slate-100 text-slate-600">Not enrolled</Badge>}</td>
              <td className="td">{p.has_consent ? <CheckCircle2 size={18} className="text-emerald-500" /> : <XCircle size={18} className="text-slate-300" />}</td>
              <td className="td">
                <div className="flex justify-end gap-1">
                  <button className="btn-ghost p-2" title="Edit" onClick={() => setModal(p)}><Pencil size={16} /></button>
                  <button className="btn-ghost p-2 text-red-600" title="Delete" onClick={() => remove(p)}><Trash2 size={16} /></button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}

      {modal && (
        <Modal title={modal.id ? 'Edit person' : 'Add person'} onClose={() => setModal(null)}>
          <PersonForm person={modal.id ? modal : null} groups={groups} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />
        </Modal>
      )}
    </div>
  );
}
