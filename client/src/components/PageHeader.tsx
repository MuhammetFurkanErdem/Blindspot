import type { ReactNode } from 'react';

interface PageHeaderProps {
  /** Üst küçük etiket (ör. "6. Sınıf Matematik · M.6.1.6") */
  eyebrow: string;
  /** Ana sayfa başlığı (ör. "6-B — Sonuçlar") */
  title: string;
  /** İsteğe bağlı kısa bilgi rozeti (ör. "6 Soru" veya "3 Soru · 01.12.2026") */
  meta?: string;
  /** Sağdaki tek satır eşit boy aksiyon tuşları */
  actions: ReactNode;
  /** İsteğe bağlı alt bölüm (ör. ilerleme çubuğu veya sınanan yanılgılar) */
  footer?: ReactNode;
  /** Yazdırma sırasında gizle */
  noPrint?: boolean;
}

/**
 * 4 quiz adımı (Quizi Yazdır, Cevap Girişi, Sonuçlar, Tekrar Kâğıdı) için
 * ortak kart, başlık hiyerarşisi ve eşit yükseklikli aksiyon çubuğu.
 */
export function PageHeader({ eyebrow, title, meta, actions, footer, noPrint = false }: PageHeaderProps) {
  return (
    <section className={`ios-card ${noPrint ? 'no-print' : ''}`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {eyebrow}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">{title}</h1>
            {meta && (
              <span className="inline-flex items-center rounded-full border border-slate-200/80 bg-slate-100/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-white/10 dark:bg-slate-800/80 dark:text-slate-300">
                {meta}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:flex-nowrap lg:justify-end">
          {actions}
        </div>
      </div>

      {footer && (
        <div className="mt-4 border-t border-slate-200/80 pt-3.5 dark:border-white/10">
          {footer}
        </div>
      )}
    </section>
  );
}
