import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { LayoutDashboard, ScanFace, Users, Layers, ClipboardList, BarChart3, Bot, Settings, LogOut, Menu, X } from 'lucide-react';
import { NAV_ROLES, useAuth } from './auth.jsx';
import { useT } from './i18n.js';

const ITEMS = [
  { key: 'dashboard', to: '/', icon: LayoutDashboard },
  { key: 'attendance', to: '/attendance', icon: ScanFace },
  { key: 'people', to: '/people', icon: Users },
  { key: 'groups', to: '/groups', icon: Layers },
  { key: 'records', to: '/records', icon: ClipboardList },
  { key: 'reports', to: '/reports', icon: BarChart3 },
  { key: 'ai', to: '/ai', icon: Bot },
  { key: 'settings', to: '/settings', icon: Settings },
];

export default function Layout() {
  const { user, role, logout } = useAuth();
  const t = useT();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const items = ITEMS.filter((i) => NAV_ROLES[i.key].includes(role));

  const nav = (
    <nav className="flex flex-1 flex-col gap-1 p-3">
      {items.map(({ key, to, icon: Icon }) => (
        <NavLink
          key={key}
          to={to}
          end={to === '/'}
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            `group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-200 ${isActive ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-900/40' : 'text-slate-300 hover:translate-x-0.5 hover:bg-slate-800 hover:text-white'}`
          }
        >
          <Icon size={18} />
          {t(`nav.${key}`)}
        </NavLink>
      ))}
    </nav>
  );

  const sidebar = (
    <>
      <div className="flex items-center gap-2.5 px-5 py-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-900/40"><ScanFace size={20} /></div>
        <span className="text-lg font-bold tracking-tight text-white">FaceAttend</span>
      </div>
      {nav}
      <div className="border-t border-slate-800 p-3 text-xs text-slate-500">Offline face attendance</div>
    </>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col bg-slate-900 lg:flex">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-slate-900">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur">
          <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-3">
            <div className="text-right leading-tight">
              <div className="text-sm font-semibold text-slate-800">{user.name}</div>
              <div className="text-xs capitalize text-slate-500">{user.role}</div>
            </div>
            <button className="btn-secondary" onClick={logout}><LogOut size={16} /><span className="hidden sm:inline">{t('nav.logout')}</span></button>
          </div>
        </header>
        <main className="page-enter flex-1 p-4 sm:p-6" key={loc.pathname.split('/')[1]}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
