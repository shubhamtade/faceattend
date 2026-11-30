import { useState } from 'react';
import { FileSpreadsheet, FileText, FileDown } from 'lucide-react';
import { api, download } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useFetch, todayStr, monthStr, daysAgoStr, fmtTime, fmtDateTime, STATUS_STYLE } from '../utils.js';
import { Spinner, Empty, ErrorBox, PageHeader, Tabs, Table, Badge } from '../ui.jsx';

const TABS = [
  { key: 'daily', label: 'Daily' }, { key: 'monthly', label: 'Monthly' }, { key: 'late', label: 'Late' },
  { key: 'absent', label: 'Absent' }, { key: 'corrections', label: 'Corrections' },
];
const CELL = {
  P: 'bg-emerald-100 text-emerald-700', L: 'bg-amber-100 text-amber-700', A: 'bg-red-100 text-red-700',
  H: 'bg-orange-100 text-orange-700', LV: 'bg-sky-100 text-sky-700',
};

export default function Reports() {
  const [tab, setTab] = useState('daily');
  const [date, setDate] = useState(todayStr());
  const [month, setMonth] = useState(monthStr());
  const [from, setFrom] = useState(daysAgoStr(30));
  const [to, setTo] = useState(todayStr());
  const [groupId, setGroupId] = useState('');
  const groupsQ = useFetch(() => api.get('/groups'));
  const groups = groupsQ.data || [];

  const params = () => {
    if (tab === 'daily') return { date, group_id: groupId };
    if (tab === 'monthly') return { month, group_id: groupId };
    if (tab === 'corrections') return { from, to };
    return { from, to, group_id: groupId };
  };
  const key = JSON.stringify([tab, params()]);
  const { data, loading, error, reload } = useFetch(() => api.get(`/reports/${tab}`, params()), [key]);

  const exportAs = (format) => download('/export', { report: tab, format, ...params() });
  const { role } = useAuth();
  const canExport = tab !== 'corrections' && role !== 'viewer';

  const rows = data && data.rows ? data.rows : [];

  return (
    <div>
      <PageHeader title="Reports" subtitle="Daily, monthly, late, absent and correction reports">
        {canExport && (
          <>
            <button className="btn-secondary" onClick={() => exportAs('xlsx')}><FileSpreadsheet size={16} /> Excel</button>
            <button className="btn-secondary" onClick={() => exportAs('csv')}><FileDown size={16} /> CSV</button>
            <button className="btn-secondary" onClick={() => exportAs('pdf')}><FileText size={16} /> PDF</button>
          </>
        )}
      </PageHeader>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />

      <div className="card mb-4 flex flex-wrap items-center gap-3 p-3">
        {tab === 'daily' && <input className="input w-auto" type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        {tab === 'monthly' && <input className="input w-auto" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />}
        {['late', 'absent', 'corrections'].includes(tab) && (
          <>
            <label className="flex items-center gap-2 text-sm text-slate-500">From <input className="input w-auto" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="flex items-center gap-2 text-sm text-slate-500">To <input className="input w-auto" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </>
        )}
        {tab !== 'corrections' && (
          <select className="input w-auto" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">All groups</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        )}
      </div>

      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner label="Loading report…" /> : !data ? null : rows.length === 0 ? (
        <div className="card"><Empty title="No data for these filters" /></div>
      ) : tab === 'daily' ? (
        <Table head={['Code', 'Name', 'Group', 'Status', 'Check-in', 'Check-out', 'Method']}>
          {rows.map((r) => (
            <tr key={r.person_id}>
              <td className="td">{r.code}</td><td className="td font-medium">{r.name}</td><td className="td">{r.group_name}</td>
              <td className="td"><Badge className={STATUS_STYLE[r.status] || STATUS_STYLE.not_marked}>{(r.status || '').replace('_', ' ')}</Badge></td>
              <td className="td">{fmtTime(r.check_in_at)}</td><td className="td">{fmtTime(r.check_out_at)}</td><td className="td capitalize">{r.method || '—'}</td>
            </tr>
          ))}
        </Table>
      ) : tab === 'monthly' ? (
        <div className="card overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50">
              <tr>
                <th className="th sticky left-0 bg-slate-50">Name</th>
                {data.days.map((d) => <th key={d} className="px-1 py-2 text-center font-semibold text-slate-500">{d.slice(8)}</th>)}
                <th className="th">P</th><th className="th">L</th><th className="th">A</th><th className="th">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.person_id}>
                  <td className="sticky left-0 whitespace-nowrap bg-white px-3 py-1.5 text-sm font-medium">{r.name}<div className="text-[10px] font-normal text-slate-400">{r.code}</div></td>
                  {data.days.map((d) => {
                    const v = (r.days && r.days[d]) || '';
                    return <td key={d} className="px-0.5 py-1 text-center"><span className={`inline-block min-w-[22px] rounded px-1 py-0.5 font-semibold ${CELL[v] || 'text-slate-300'}`}>{v || '·'}</span></td>;
                  })}
                  <td className="td">{r.present}</td><td className="td">{r.late}</td><td className="td">{r.absent}</td>
                  <td className="td font-semibold">{Number(r.percent).toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'late' ? (
        <Table head={['Date', 'Code', 'Name', 'Group', 'Check-in']}>
          {rows.map((r, i) => <tr key={i}><td className="td">{r.date}</td><td className="td">{r.code}</td><td className="td font-medium">{r.name}</td><td className="td">{r.group_name}</td><td className="td">{fmtTime(r.check_in_at)}</td></tr>)}
        </Table>
      ) : tab === 'absent' ? (
        <Table head={['Date', 'Code', 'Name', 'Group']}>
          {rows.map((r, i) => <tr key={i}><td className="td">{r.date}</td><td className="td">{r.code}</td><td className="td font-medium">{r.name}</td><td className="td">{r.group_name}</td></tr>)}
        </Table>
      ) : (
        <Table head={['When', 'Person', 'Old', 'New', 'Reason', 'By']}>
          {rows.map((r, i) => <tr key={i}><td className="td">{fmtDateTime(r.at)}</td><td className="td font-medium">{r.person_name}</td><td className="td">{r.old_value}</td><td className="td">{r.new_value}</td><td className="td">{r.reason}</td><td className="td">{r.by_user}</td></tr>)}
        </Table>
      )}
    </div>
  );
}
