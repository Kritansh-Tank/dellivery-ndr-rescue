import React, { useEffect, useState } from 'react';
import {
  FlaskConical,
  LayoutDashboard,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import { BrandsPage } from './pages/BrandsPage';
import { CustomerChatPage } from './pages/CustomerChatPage';
import { EvalPage } from './pages/EvalPage';
import { OpsConsolePage } from './pages/OpsConsolePage';

type Route =
  | { name: 'ops' }
  | { name: 'chat'; id: string }
  | { name: 'brands' }
  | { name: 'eval' };

function parseRoute(pathname: string): Route {
  if (pathname.startsWith('/chat/')) {
    return { name: 'chat', id: decodeURIComponent(pathname.slice(6)) };
  }
  if (pathname === '/brands') return { name: 'brands' };
  if (pathname === '/eval') return { name: 'eval' };
  return { name: 'ops' };
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    setRoute(parseRoute(path));
  };

  const navItems = [
    { path: '/', label: 'Ops Console', active: route.name === 'ops', Icon: LayoutDashboard },
    { path: '/brands', label: 'Brand Config', active: route.name === 'brands', Icon: SlidersHorizontal },
    { path: '/eval', label: 'Eval Report', active: route.name === 'eval', Icon: FlaskConical },
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-2.5">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <Truck className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight text-slate-900">
                Dellivery NDR Rescue
              </div>
              <div className="text-[10px] text-slate-500">
                Cloudflare Workers · D1 · Groq
              </div>
            </div>
          </button>

          <nav className="flex items-center gap-1">
            {navItems.map(({ path, label, active, Icon }) => (
              <button
                key={path}
                onClick={() => navigate(path)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-4">
        {route.name === 'ops' && (
          <OpsConsolePage onOpenChat={(id) => navigate(`/chat/${encodeURIComponent(id)}`)} />
        )}
        {route.name === 'chat' && (
          <CustomerChatPage conversationId={route.id} onBack={() => navigate('/')} />
        )}
        {route.name === 'brands' && <BrandsPage />}
        {route.name === 'eval' && <EvalPage />}
      </main>
    </div>
  );
}

