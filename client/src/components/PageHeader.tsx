import type { ReactNode } from 'react';

interface PageHeaderProps {
  /** Üst küçük etiket (ör. "6. Sınıf Matematik · M.6.1.6") */
  eyebrow: string;
  /** Ana sayfa başlığı (ör. "6-B — Sonuçlar") */
  title: string;
  /** İsteğe bağlı kısa bilgi rozeti (ör. "6 Soru" veya "3 Soru · 01.12.2026") */
  meta?: string;
  /** İsteğe bağlı ayar anahtarı (mobilde tam genişlik kapsül satır, masaüstünde butonlarla aynı satırda) */
  toggle?: ReactNode;
  /** İsteğe bağlı ikincil aksiyon (masaüstünde toggle'ın solunda, mobilde toggle'ın altında — toggle yerini kaydırmaz) */
  leadingAction?: ReactNode;
  /** Aksiyon butonları */
  actions: ReactNode;
  /** Mobilde buton sütun sayısı (1: tam genişlik, 2: eşit 2 sütun / 2x2 ızgara) */
  mobileColumns?: 1 | 2;
  /** İsteğe bağlı alt bölüm (ör. ilerleme çubuğu veya sınanan yanılgılar) */
  footer?: ReactNode;
  /** Yazdırma sırasında gizle */
  noPrint?: boolean;
}

/**
 * 4 quiz adımı (Quizi Yazdır, Cevap Girişi, Sonuçlar, Tekrar Kâğıdı) için
 * ortak kart, başlık hiyerarşisi, temiz toggle satırı ve simetrik aksiyon çubuğu.
 */
export function PageHeader({
  eyebrow,
  title,
  meta,
  toggle,
  leadingAction,
  actions,
  mobileColumns = 2,
  footer,
  noPrint = false,
}: PageHeaderProps) {
  return (
    <section className={`ios-card ${noPrint ? 'no-print' : ''}`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {eyebrow}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">{title}</h1>
            {meta && (
              <span className="inline-flex items-center rounded-full border border-slate-200/80 bg-slate-100/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-white/10 dark:bg-slate-800/80 dark:text-slate-300">
                {meta}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2.5 lg:shrink-0 lg:flex-row lg:items-center lg:gap-2">
          {toggle && (
            <div className="order-1 rounded-2xl border border-slate-200/80 bg-slate-50/90 px-3.5 py-0.5 lg:order-2 lg:h-10 lg:rounded-full lg:px-3.5 lg:py-0 dark:border-white/10 dark:bg-slate-800/55">
              {toggle}
            </div>
          )}
          {leadingAction && <div className="order-2 lg:order-1">{leadingAction}</div>}
          <div
            className={`order-3 grid gap-2 ${
              mobileColumns === 1 ? 'grid-cols-1' : 'grid-cols-2'
            } lg:flex lg:flex-nowrap lg:items-center`}
          >
            {actions}
          </div>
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
