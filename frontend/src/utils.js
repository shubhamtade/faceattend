import { useEffect, useState, useCallback } from 'react';

const pad = (n) => String(n).padStart(2, '0');
const fmtLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayStr = () => fmtLocal(new Date());
export const monthStr = () => todayStr().slice(0, 7);
export const daysAgoStr = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return fmtLocal(d);
};

export function fmtTime(iso) {
  if (!iso) return '—';
  const m = /T(\d{2}:\d{2})/.exec(iso);
  return m ? m[1] : iso;
}
export function fmtDateTime(iso) {
  if (!iso) return '—';
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  return m ? `${m[1]} ${m[2]}` : iso;
}

export function useFetch(fn, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve()
      .then(fn)
      .then((d) => alive && setState({ data: d, loading: false, error: null }))
      .catch((e) => alive && setState({ data: null, loading: false, error: e.message || 'Error' }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...state, reload };
}

export const STATUS_STYLE = {
  present: 'bg-emerald-100 text-emerald-700',
  late: 'bg-amber-100 text-amber-700',
  half_day: 'bg-orange-100 text-orange-700',
  absent: 'bg-red-100 text-red-700',
  leave: 'bg-sky-100 text-sky-700',
  unscheduled: 'bg-slate-100 text-slate-600',
  not_marked: 'bg-slate-100 text-slate-500',
};

export const DEFAULT_CONSENT =
  'I consent to {{organisation}} collecting and storing my facial data (face templates and photos) solely for the purpose of recording my attendance. ' +
  'The data is stored on this device only, is protected by encryption, is not shared with third parties, and will be deleted when I ask or when I leave the organisation. ' +
  'I understand I can withdraw this consent at any time, which will delete my face data. For minors, a parent or guardian gives this consent on their behalf.';

export const TIMEZONES = [
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Dhaka', 'Asia/Kathmandu', 'Asia/Colombo', 'Asia/Singapore',
  'Asia/Tokyo', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago',
  'America/Los_Angeles', 'Australia/Sydney', 'Africa/Nairobi', 'UTC',
];
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
