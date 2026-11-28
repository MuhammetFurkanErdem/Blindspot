import { useEffect, useState } from 'react';
import { HomePage } from './pages/HomePage.js';
import { PrintTicketPage } from './pages/PrintTicketPage.js';
import { EntryPage } from './pages/EntryPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { RetestPrintPage } from './pages/RetestPrintPage.js';

type Route =
  | { page: 'home' }
  | { page: 'print' | 'enter' | 'dashboard' | 'retest'; ticketId: number };

function parseHash(hash: string): Route {
  const m = /^#\/tickets\/(\d+)\/(print|enter|dashboard|retest)$/.exec(hash);
  if (m) return { page: m[2] as 'print' | 'enter' | 'dashboard' | 'retest', ticketId: Number(m[1]) };
  return { page: 'home' };
}

const STEPS: { page: 'print' | 'enter' | 'dashboard' | 'retest'; label: string }[] = [
  { page: 'print', label: '1. A4 Kâğıt' },
  { page: 'enter', label: '2. Veri Girişi' },
  { page: 'dashboard', label: '3. Karar Paneli' },
  { page: 'retest', label: '4. Tekrar Kâğıdı' },
];

export function App() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (hash: string) => {
    if (window.location.hash !== hash) window.location.hash = hash;
    else setRoute(parseHash(hash));
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => navigate('#/')}
            className="flex items-center gap-2 text-left"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-rose-600 text-sm font-black text-white">
              KN
            </span>
            <div>
              <div className="text-sm font-bold leading-tight text-slate-900">Kör Nokta</div>
              <div className="text-[11px] text-slate-500">Öğretmen Tanılama Paneli</div>
            </div>
          </button>

          {route.page !== 'home' && (
            <nav aria-label="Bilet adımları" className="flex flex-wrap items-center gap-1">
              {STEPS.map((s) => {
                const active = route.page === s.page;
                return (
                  <button
                    key={s.page}
                    type="button"
                    onClick={() => navigate(`#/tickets/${route.ticketId}/${s.page}`)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {route.page === 'home' && <HomePage navigate={navigate} />}
        {route.page === 'print' && <PrintTicketPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'enter' && <EntryPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'dashboard' && <DashboardPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'retest' && <RetestPrintPage ticketId={route.ticketId} navigate={navigate} />}
      </main>
    </div>
  );
}
