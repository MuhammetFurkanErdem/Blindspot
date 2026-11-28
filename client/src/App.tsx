import { useEffect, useState } from 'react';
import { HomePage } from './pages/HomePage.js';
import { CreateObjectivePage } from './pages/CreateObjectivePage.js';
import { PrintTicketPage } from './pages/PrintTicketPage.js';
import { EntryPage } from './pages/EntryPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { RetestPrintPage } from './pages/RetestPrintPage.js';

type Route =
  | { page: 'home' }
  | { page: 'new-objective' }
  | { page: 'print' | 'enter' | 'dashboard' | 'retest'; ticketId: number };

type Theme = 'light' | 'dark';

function parseHash(hash: string): Route {
  if (hash === '#/objectives/new') return { page: 'new-objective' };
  const m = /^#\/tickets\/(\d+)\/(print|enter|dashboard|retest)$/.exec(hash);
  if (m) return { page: m[2] as 'print' | 'enter' | 'dashboard' | 'retest', ticketId: Number(m[1]) };
  return { page: 'home' };
}

function getInitialTheme(): Theme {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) return 'dark';
  return 'light';
}

const STEPS: { page: 'print' | 'enter' | 'dashboard' | 'retest'; label: string }[] = [
  { page: 'print', label: '1. A4 Kâğıt' },
  { page: 'enter', label: '2. Veri Girişi' },
  { page: 'dashboard', label: '3. Karar Paneli' },
  { page: 'retest', label: '4. Tekrar Kâğıdı' },
];

export function App() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('kornokta-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Kullanıcı özel bir tercih kaydetmediyse sistem teması değişimini izle
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => {
      try {
        if (!localStorage.getItem('kornokta-theme')) setTheme(e.matches ? 'dark' : 'light');
      } catch {
        // ignore
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const navigate = (hash: string) => {
    if (window.location.hash !== hash) window.location.hash = hash;
    else setRoute(parseHash(hash));
  };

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 transition-colors duration-200 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Apple tarzı buğulu cam üst çubuk */}
      <header className="no-print sticky top-0 z-30 border-b border-black/5 bg-white/75 backdrop-blur-xl transition-colors dark:border-white/10 dark:bg-[#0B0F17]/75">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <button
            type="button"
            onClick={() => navigate('#/')}
            className="flex shrink-0 items-center gap-2.5 text-left transition-opacity hover:opacity-85"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-extrabold tracking-tight text-white dark:bg-white dark:text-slate-950">
              KN
            </span>
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">Kör Nokta</div>
              <div className="hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
                Öğretmen Tanılama Paneli
              </div>
            </div>
          </button>

          {/* Masaüstü / Tablet 4 adımlı pill navigasyon */}
          {route.page !== 'home' && route.page !== 'new-objective' && (
            <nav
              aria-label="Quiz adımları"
              className="hidden items-center gap-1 rounded-full border border-black/5 bg-slate-100/80 p-1 md:flex dark:border-white/10 dark:bg-slate-800/70"
            >
              {STEPS.map((s) => {
                const active = route.page === s.page;
                return (
                  <button
                    key={s.page}
                    type="button"
                    onClick={() => navigate(`#/tickets/${route.ticketId}/${s.page}`)}
                    className={`rounded-full px-3.5 py-1 text-xs font-medium whitespace-nowrap transition-all ${
                      active
                        ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-950 dark:text-white'
                        : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Tema geçiş düğmesi */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Açık moda geç' : 'Koyu moda geç'}
            title={theme === 'dark' ? 'Açık moda geç' : 'Koyu moda geç'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/8 bg-white/80 text-slate-700 transition-colors hover:bg-slate-100 dark:border-white/10 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700/80"
          >
            {theme === 'dark' ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
        </div>

        {/* Mobil (< md) yatay kaydırılabilir kompakt adım çubuğu */}
        {route.page !== 'home' && route.page !== 'new-objective' && (
          <nav
            aria-label="Quiz adımları (mobil)"
            className="no-scrollbar flex items-center gap-1 overflow-x-auto border-t border-black/5 px-4 py-1.5 md:hidden dark:border-white/10"
          >
            {STEPS.map((s) => {
              const active = route.page === s.page;
              return (
                <button
                  key={s.page}
                  type="button"
                  onClick={() => navigate(`#/tickets/${route.ticketId}/${s.page}`)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap transition-all ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7">
        {route.page === 'home' && <HomePage navigate={navigate} />}
        {route.page === 'new-objective' && <CreateObjectivePage navigate={navigate} />}
        {route.page === 'print' && <PrintTicketPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'enter' && <EntryPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'dashboard' && <DashboardPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'retest' && <RetestPrintPage ticketId={route.ticketId} navigate={navigate} />}
      </main>
    </div>
  );
}
