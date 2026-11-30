import { useCallback, useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { WifiOff, RefreshCw } from 'lucide-react';
import { api } from './api.js';
import { AuthProvider, NAV_ROLES, useAuth } from './auth.jsx';
import { ToastProvider } from './toast.jsx';
import { LangContext, useLang } from './i18n.js';
import { Spinner } from './ui.jsx';
import Layout from './Layout.jsx';
import Login from './pages/Login.jsx';
import Setup from './pages/Setup.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Attendance from './pages/Attendance.jsx';
import People from './pages/People.jsx';
import PersonDetail from './pages/PersonDetail.jsx';
import Groups from './pages/Groups.jsx';
import Records from './pages/Records.jsx';
import Reports from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';
import AIAssistant from './pages/AIAssistant.jsx';

function Guard({ page, children }) {
  const { role } = useAuth();
  if (!NAV_ROLES[page].includes(role)) return <Navigate to="/" replace />;
  return children;
}

function Authed() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner label="Loading…" className="min-h-screen" />;
  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="attendance" element={<Guard page="attendance"><Attendance /></Guard>} />
        <Route path="people" element={<Guard page="people"><People /></Guard>} />
        <Route path="people/:id" element={<Guard page="people"><PersonDetail /></Guard>} />
        <Route path="groups" element={<Guard page="groups"><Groups /></Guard>} />
        <Route path="records" element={<Guard page="records"><Records /></Guard>} />
        <Route path="reports" element={<Guard page="reports"><Reports /></Guard>} />
        <Route path="ai" element={<Guard page="ai"><AIAssistant /></Guard>} />
        <Route path="settings" element={<Guard page="settings"><Settings /></Guard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function Boot() {
  const [health, setHealth] = useState({ state: 'loading' });
  const [lang, setLangState] = useState(() => {
    try { return localStorage.getItem('fa_lang') || 'en'; } catch { return 'en'; }
  });
  const setLang = useCallback((l) => {
    setLangState(l);
    try { localStorage.setItem('fa_lang', l); } catch { /* ignore */ }
  }, []);

  const check = useCallback(() => {
    setHealth({ state: 'loading' });
    api.get('/health')
      .then((h) => setHealth({ state: h.setup_complete ? 'ready' : 'setup', data: h }))
      .catch(() => setHealth({ state: 'down' }));
  }, []);
  useEffect(() => { check(); }, [check]);

  let body;
  if (health.state === 'loading') {
    body = <Spinner label="Connecting to FaceAttend…" className="min-h-screen" />;
  } else if (health.state === 'down') {
    body = (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="card max-w-md p-8 text-center">
          <WifiOff className="mx-auto mb-3 text-slate-400" size={44} />
          <h1 className="text-xl font-bold">Backend not reachable</h1>
          <p className="mt-2 text-sm text-slate-500">
            FaceAttend could not reach its recognition engine. It may still be starting up. Wait a few seconds and try again.
          </p>
          <button className="btn-primary mt-5" onClick={check}><RefreshCw size={16} /> Retry</button>
        </div>
      </div>
    );
  } else if (health.state === 'setup') {
    body = <Setup onDone={check} />;
  } else {
    body = (
      <AuthProvider enabled>
        <LangLoader />
        <Authed />
      </AuthProvider>
    );
  }
  return <LangContext.Provider value={{ lang, setLang }}>{body}</LangContext.Provider>;
}

/** Loads the language from /api/settings once logged in. */
function LangLoader() {
  const { user } = useAuth();
  const { setLang } = useLang();
  useEffect(() => {
    if (!user) return;
    api.get('/settings').then((s) => s && s.language && setLang(s.language)).catch(() => {});
  }, [user, setLang]);
  return null;
}

export default function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <Boot />
      </ToastProvider>
    </HashRouter>
  );
}
