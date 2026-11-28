import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HomePage } from './pages/HomePage.js';
import { CreateObjectivePage } from './pages/CreateObjectivePage.js';
import { PrintTicketPage } from './pages/PrintTicketPage.js';
import { EntryPage } from './pages/EntryPage.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { RetestPrintPage } from './pages/RetestPrintPage.js';
import { useScrollCompact } from './hooks/useScrollDirection.js';

type Route =
  | { page: 'home' }
  | { page: 'new-objective' }
  | { page: 'print' | 'enter' | 'dashboard' | 'retest'; ticketId: number };

type Theme = 'light' | 'dark';
type StepPage = 'print' | 'enter' | 'dashboard' | 'retest';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function parseHash(hash: string): Route {
  if (hash === '#/objectives/new') return { page: 'new-objective' };
  const m = /^#\/tickets\/(\d+)\/(print|enter|dashboard|retest)$/.exec(hash);
  if (m) return { page: m[2] as StepPage, ticketId: Number(m[1]) };
  return { page: 'home' };
}

function getInitialTheme(): Theme {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) return 'dark';
  return 'light';
}

const STEPS: { page: StepPage; label: string; shortLabel: string }[] = [
  { page: 'print', label: '1. Quizi Yazdır', shortLabel: 'Quiz' },
  { page: 'enter', label: '2. Cevapları Gir', shortLabel: 'Giriş' },
  { page: 'dashboard', label: '3. Sonuçlar', shortLabel: 'Sonuçlar' },
  { page: 'retest', label: '4. Tekrar Kâğıdı', shortLabel: 'Tekrar' },
];

function TabIcon({ page, active }: { page: StepPage; active: boolean }) {
  const sw = active ? 2.15 : 1.7;
  if (page === 'print') {
    return (
      <svg viewBox="0 0 24 24" className="h-[21px] w-[21px] shrink-0" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9V2h12v7" />
        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <rect x="6" y="14" width="12" height="8" fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.18 : 0} />
      </svg>
    );
  }
  if (page === 'enter') {
    return (
      <svg viewBox="0 0 24 24" className="h-[21px] w-[21px] shrink-0" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 20h9" />
        <path
          d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"
          fill={active ? 'currentColor' : 'none'}
          fillOpacity={active ? 0.18 : 0}
        />
      </svg>
    );
  }
  if (page === 'dashboard') {
    return (
      <svg viewBox="0 0 24 24" className="h-[21px] w-[21px] shrink-0" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.14 : 0} />
        <circle cx="12" cy="12" r="4.5" />
        <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-[21px] w-[21px] shrink-0" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

/** Masaüstü (md+) liquid glass sekme şeridi — ref + ResizeObserver ile kayan cam kapsül */
function DesktopStepTabs({
  activePage,
  ticketId,
  navigate,
}: {
  activePage: StepPage;
  ticketId: number;
  navigate: (hash: string) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [indicator, setIndicator] = useState({ x: 0, w: 0, ready: false });

  const measure = useCallback(() => {
    const idx = STEPS.findIndex((s) => s.page === activePage);
    const btn = btnRefs.current[idx];
    if (!btn) return;
    setIndicator({ x: btn.offsetLeft, w: btn.offsetWidth, ready: btn.offsetWidth > 0 });
  }, [activePage]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    btnRefs.current.forEach((b) => b && ro.observe(b));
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  return (
    <nav
      aria-label="Quiz adımları"
      className="liquid-glass-surface hidden rounded-full p-1.5 md:flex"
    >
      <div ref={trackRef} className="relative flex items-center gap-0.5">
        <span
          aria-hidden="true"
          className="liquid-glass-capsule liquid-glass-capsule-desktop pointer-events-none absolute inset-y-0 left-0 rounded-full"
          style={{
            transform: `translateX(${indicator.x}px)`,
            width: `${indicator.w}px`,
            opacity: indicator.ready ? 1 : 0,
          }}
        />
        {STEPS.map((s, idx) => {
          const active = activePage === s.page;
          return (
            <button
              key={s.page}
              ref={(el) => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => navigate(`#/tickets/${ticketId}/${s.page}`)}
              className={`relative z-10 rounded-full px-3 py-1.5 text-[11.5px] whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 lg:px-3.5 lg:text-xs ${
                active
                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                  : 'font-medium text-slate-700 hover:bg-white/45 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    const meta = document.getElementById('theme-color-meta');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0B0F17' : '#F6F7F9');
    try {
      localStorage.setItem('kornokta-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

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

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') setInstallPrompt(null);
  };

  const showSteps = route.page !== 'home' && route.page !== 'new-objective';
  const activeStepIdx = showSteps ? Math.max(0, STEPS.findIndex((s) => s.page === route.page)) : 0;
  const { compact: tabCompact, expand: expandTabBar } = useScrollCompact(
    showSteps,
    route.page === 'home' || route.page === 'new-objective' ? route.page : `${route.ticketId}-${route.page}`
  );

  return (
    <div className="min-h-dvh bg-[#F6F7F9] text-slate-900 transition-colors duration-200 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Yapışkan, liquid-glass 3 kolonlu üst çubuk — <main> ile birebir aynı kapsayıcı */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-900/8 bg-white/75 backdrop-blur-xl backdrop-saturate-150 transition-colors dark:border-white/10 dark:bg-[#0B0F17]/75">
        <div className="mx-auto grid w-full max-w-5xl grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-3 md:px-6">
          {/* Sol: Logo + Marka */}
          <button
            type="button"
            onClick={() => navigate('#/')}
            className="flex min-w-0 items-center gap-2.5 justify-self-start rounded-lg text-left transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60"
          >
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-xs dark:bg-rose-500">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="8" />
                <circle cx="12" cy="12" r="3.5" />
                <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <div className="min-w-0 leading-tight">
              <div
                className={`truncate font-extrabold tracking-tight text-slate-950 dark:text-white ${
                  showSteps ? 'text-lg lg:text-[21px]' : 'text-xl sm:text-[22px]'
                }`}
              >
                Kör Nokta
              </div>
              <div
                className={`truncate text-xs text-slate-600 dark:text-slate-300 ${
                  showSteps ? 'hidden lg:block' : 'hidden sm:block'
                }`}
              >
                Sınıfın gizli yanlışlarını bulur
              </div>
            </div>
          </button>

          {/* Orta: Masaüstü liquid glass 4 adımlı sekmeler (mobilde gizli) */}
          <div className="justify-self-center">
            {showSteps && (
              <DesktopStepTabs activePage={route.page} ticketId={route.ticketId} navigate={navigate} />
            )}
          </div>

          {/* Sağ: (varsa) PWA yükle tuşu + 40x40 yuvarlak liquid glass tema tuşu (.btn-icon) */}
          <div className="flex items-center gap-2 justify-self-end">
            {installPrompt && (
              <button
                type="button"
                onClick={() => void handleInstallPwa()}
                aria-label="Uygulamayı ana ekrana yükle"
                title="Uygulamayı Yükle"
                className="btn-icon"
              >
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3v12m0 0-4-4m4 4 4-4" />
                  <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                </svg>
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Açık moda geç' : 'Koyu moda geç'}
              title={theme === 'dark' ? 'Açık moda geç' : 'Koyu moda geç'}
              className="btn-icon"
            >
              {theme === 'dark' ? (
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      <main
        className={`mx-auto w-full max-w-5xl px-4 py-6 md:px-6 md:py-8 ${
          showSteps ? 'pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-8' : ''
        }`}
      >
        {route.page === 'home' && <HomePage navigate={navigate} />}
        {route.page === 'new-objective' && <CreateObjectivePage navigate={navigate} />}
        {route.page === 'print' && <PrintTicketPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'enter' && <EntryPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'dashboard' && <DashboardPage ticketId={route.ticketId} navigate={navigate} />}
        {route.page === 'retest' && <RetestPrintPage ticketId={route.ticketId} navigate={navigate} />}
      </main>

      {/* Mobil Alt Tab Bar (iOS 26 "liquid glass" yüzen hap — kaydırma ile akıcı küçülür/büyür) */}
      {showSteps && (
        <div className="no-print print:hidden pointer-events-none fixed inset-x-0 bottom-0 z-40 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <div
            data-compact={tabCompact ? 'true' : 'false'}
            className="liquid-glass-shell mx-auto w-full max-w-[344px] px-4 data-[compact=true]:max-w-[244px]"
          >
            <nav
              aria-label="Quiz adımları"
              data-compact={tabCompact ? 'true' : 'false'}
              onPointerDown={() => {
                if (tabCompact) expandTabBar();
              }}
              onFocus={() => {
                if (tabCompact) expandTabBar();
              }}
              className="liquid-glass-bar pointer-events-auto rounded-full p-1 data-[compact=true]:p-1"
            >
              <div className="relative grid grid-cols-4">
                {/* Aktif sekme arkasında kayan cam kapsül */}
                <span
                  aria-hidden="true"
                  className="liquid-glass-capsule pointer-events-none absolute inset-y-0 left-0 w-1/4 rounded-full"
                  style={{ transform: `translateX(${activeStepIdx * 100}%)` }}
                />

                {STEPS.map((s) => {
                  const active = route.page === s.page;
                  return (
                    <button
                      key={s.page}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      aria-label={s.label}
                      onClick={() => navigate(`#/tickets/${route.ticketId}/${s.page}`)}
                      className={`relative z-10 flex min-h-[48px] flex-col items-center justify-center rounded-full py-1 transition-[min-height,transform] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 data-[compact=true]:min-h-[44px] ${
                        active
                          ? 'font-semibold text-rose-600 dark:text-rose-400'
                          : 'font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                      data-compact={tabCompact ? 'true' : 'false'}
                    >
                      <TabIcon page={s.page} active={active} />
                      <span className="tab-label-row mt-0.5">
                        <span className="tab-label-inner text-[10.5px] leading-tight">{s.shortLabel}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>
          </div>
        </div>
      )}
    </div>
  );
}
