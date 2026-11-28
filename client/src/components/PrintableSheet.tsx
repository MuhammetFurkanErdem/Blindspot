import { useEffect, useRef, useState } from 'react';
import type { Item, Objective, Ticket } from '../../../shared/types.js';
import { OpticalForm } from './OpticalForm.js';

interface Props {
  title: string;
  subtitle?: string;
  ticket: Ticket;
  objective: Objective;
  items: Item[];
  dateLabel?: string;
  showAnswerKey?: boolean;
}

const A4_PREVIEW_PX = 794; // 210mm @ 96dpi

/**
 * Tek sayfaya (A4) sığan sade, yüksek kontrastlı yazdırılabilir sınav kâğıdı.
 * Dar ekranlarda 794px sabit A4 genişliğinde render edilip CSS transform scale ile küçültülür;
 * @media print içinde transform sıfırlanır ve tam A4 basılır.
 */
export function PrintableSheet({
  title,
  subtitle,
  ticket,
  objective,
  items,
  dateLabel,
  showAnswerKey = false,
}: Props) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const [scale, setScale] = useState(1);
  const [scaledHeight, setScaledHeight] = useState<number | undefined>(undefined);

  useEffect(() => {
    const frame = frameRef.current;
    const sheet = sheetRef.current;
    if (!frame || !sheet || typeof ResizeObserver === 'undefined') return;

    const recalc = () => {
      const avail = frame.clientWidth;
      const nextScale = avail > 0 && avail < A4_PREVIEW_PX ? avail / A4_PREVIEW_PX : 1;
      setScale(nextScale);
      if (nextScale < 1) {
        setScaledHeight(Math.ceil(sheet.offsetHeight * nextScale));
      } else {
        setScaledHeight(undefined);
      }
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(frame);
    ro.observe(sheet);
    return () => ro.disconnect();
  }, [items.length, showAnswerKey, subtitle]);

  const dateText =
    dateLabel ??
    new Date(ticket.createdAt).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

  const isScaled = scale < 0.995;

  return (
    <div className="mx-auto w-full max-w-[794px]">
      {isScaled && (
        <p className="no-print mb-2 text-center text-xs text-slate-600 dark:text-slate-300">
          Önizleme küçültülmüştür, yazdırınca tam A4 çıkar.
        </p>
      )}

      <div
        ref={frameRef}
        className="print-sheet-frame w-full overflow-hidden"
        style={isScaled && scaledHeight ? { height: `${scaledHeight}px` } : undefined}
      >
        <article
          ref={sheetRef}
          className="print-sheet print-sheet-scaler rounded-xl border border-slate-300 bg-white p-6 text-slate-950 shadow-xs dark:border-slate-700"
          style={
            isScaled
              ? {
                  width: `${A4_PREVIEW_PX}px`,
                  maxWidth: 'none',
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                }
              : undefined
          }
        >
          {/* Kompakt tek satırlı üst başlık */}
          <header className="flex items-center justify-between gap-3 border-b-2 border-slate-900 pb-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h1 className="text-base font-bold leading-tight text-slate-950">{title}</h1>
                <span className="text-[11px] font-medium text-slate-600">
                  {objective.grade}. Sınıf {objective.subject} · {objective.code} — {objective.title}
                </span>
              </div>
              {subtitle && <p className="mt-0.5 text-[10.5px] text-slate-600">{subtitle}</p>}
            </div>

            <div className="flex shrink-0 items-center gap-3 text-[11px] text-slate-800">
              <span>
                <strong>Sınıf:</strong> {ticket.classLabel} &nbsp;·&nbsp; <strong>Tarih:</strong> {dateText}
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-800">Yoklama No:</span>
                <div className="flex gap-1" aria-label="Yoklama numarası kutuları">
                  <span className="inline-block h-6 w-6 rounded-xs border-[1.5px] border-slate-900" />
                  <span className="inline-block h-6 w-6 rounded-xs border-[1.5px] border-slate-900" />
                </div>
              </div>
            </div>
          </header>

          {/* İnce, çerçevesiz tek satırlık yönerge */}
          <p className="mt-1.5 text-[10.5px] text-slate-700">
            Her soru için doğru şıkkı ve ne kadar emin olduğunu (1–3) alttaki forma işaretle. Ad-soyad yazma.
          </p>

          {/* Sorular — klasik, çerçevesiz, yüksek okunabilirlikli sınav düzeni */}
          <ol className="mt-2 divide-y divide-slate-200">
            {items.map((item, idx) => (
              <li key={item.id} className="print-question py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[12px] font-semibold leading-snug text-slate-950">
                    <span className="mr-1.5 font-bold">{idx + 1}.</span>
                    {item.stem}
                  </p>
                  {showAnswerKey && (
                    <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                      {item.id} · {item.context}
                    </span>
                  )}
                </div>

                {item.figureSvg && (
                  <div
                    className="my-1.5 flex justify-center [&>svg]:max-h-16 [&>svg]:w-auto"
                    dangerouslySetInnerHTML={{ __html: item.figureSvg }}
                  />
                )}

                {/* 2 sütunlu kompakt şıklar */}
                <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5">
                  {item.options.map((opt) => (
                    <div
                      key={opt.label}
                      className={`flex items-baseline gap-1.5 rounded px-1 py-0.5 text-[11px] leading-snug ${
                        showAnswerKey && opt.isCorrect ? 'bg-emerald-50 font-semibold text-emerald-950' : 'text-slate-900'
                      }`}
                    >
                      <span
                        className={`shrink-0 font-bold ${
                          showAnswerKey && opt.isCorrect ? 'text-emerald-800' : 'text-slate-900'
                        }`}
                      >
                        {opt.label})
                      </span>
                      <span>
                        {opt.text}
                        {showAnswerKey && opt.misconceptionId && (
                          <span className="ml-1 rounded bg-rose-100 px-1 text-[9.5px] font-semibold text-rose-800">
                            {opt.misconceptionId}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ol>

          {/* Optik Cevap Formu (OMR) */}
          <OpticalForm items={items} showAnswerKey={showAnswerKey} />

          {/* İnce alt bilgi */}
          <footer className="mt-2 flex items-center justify-between pt-1 text-[9px] text-slate-500">
            <span>Kör Nokta — Kısa Quiz (#{ticket.id})</span>
            <span>Kişisel veri içermez · Yalnızca Yoklama No</span>
          </footer>
        </article>
      </div>
    </div>
  );
}
