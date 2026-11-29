import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item, Objective, OptionLabel, Ticket } from '../../../shared/types.js';
import { OpticalForm } from './OpticalForm.js';

interface Props {
  title: string;
  subtitle?: string;
  ticket: Ticket;
  objective: Objective;
  items: Item[];
  dateLabel?: string;
  showAnswerKey?: boolean;
  editingAnswerKey?: boolean;
  draftAnswers?: Record<string, OptionLabel>;
  onSelectAnswer?: (itemId: string, label: OptionLabel) => void;
}

const OPTION_LABELS: OptionLabel[] = ['A', 'B', 'C', 'D'];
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
  editingAnswerKey = false,
  draftAnswers,
  onSelectAnswer,
}: Props) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const [scale, setScale] = useState(1);
  const [scaledHeight, setScaledHeight] = useState<number | undefined>(undefined);

  const effectiveItems = useMemo(() => {
    if (!editingAnswerKey || !draftAnswers) return items;
    return items.map((item) => {
      const selected = draftAnswers[item.id];
      if (!selected) return item;
      return {
        ...item,
        options: item.options.map((opt) => ({
          ...opt,
          isCorrect: opt.label === selected,
        })),
      };
    });
  }, [items, editingAnswerKey, draftAnswers]);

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
  }, [items.length, showAnswerKey, editingAnswerKey, subtitle]);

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
            {effectiveItems.map((item, idx) => {
              const activeCorrect = item.options.find((o) => o.isCorrect)?.label;
              return (
                <li key={item.id} className="print-question py-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[12px] font-semibold leading-snug text-slate-950">
                      <span className="mr-1.5 font-bold">{idx + 1}.</span>
                      {item.stem}
                    </p>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {editingAnswerKey && onSelectAnswer && (
                        <div
                          role="group"
                          aria-label={`Soru ${idx + 1} doğru şık seçici`}
                          className="no-print print:hidden inline-flex items-center overflow-hidden rounded-md border border-slate-300 bg-slate-50"
                        >
                          {OPTION_LABELS.map((lbl) => {
                            const selected = activeCorrect === lbl;
                            return (
                              <button
                                key={lbl}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => onSelectAnswer(item.id, lbl)}
                                className={`px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                                  selected
                                    ? 'bg-emerald-600 text-white'
                                    : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-900'
                                }`}
                              >
                                {lbl}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {showAnswerKey && (
                        <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                          {item.id} · {item.context}
                        </span>
                      )}
                    </div>
                  </div>

                  {item.figureSvg && (
                    <div
                      className="my-1.5 flex justify-center [&>svg]:max-h-16 [&>svg]:w-auto"
                      dangerouslySetInnerHTML={{ __html: item.figureSvg }}
                    />
                  )}

                  {/* 2 sütunlu kompakt şıklar */}
                  <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5">
                    {item.options.map((opt) => {
                      const isCorrectShown = showAnswerKey && opt.isCorrect;
                      const interactive = editingAnswerKey && Boolean(onSelectAnswer);
                      return (
                        <div
                          key={opt.label}
                          role={interactive ? 'button' : undefined}
                          tabIndex={interactive ? 0 : undefined}
                          aria-pressed={interactive ? opt.isCorrect : undefined}
                          onClick={interactive ? () => onSelectAnswer?.(item.id, opt.label) : undefined}
                          onKeyDown={
                            interactive
                              ? (e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onSelectAnswer?.(item.id, opt.label);
                                  }
                                }
                              : undefined
                          }
                          className={`flex items-baseline gap-1.5 rounded px-1 py-0.5 text-[11px] leading-snug transition-colors ${
                            interactive ? 'cursor-pointer select-none' : ''
                          } ${
                            isCorrectShown
                              ? interactive
                                ? 'bg-emerald-100 font-semibold text-emerald-950 ring-1 ring-emerald-500/60 print:bg-emerald-50 print:ring-0'
                                : 'bg-emerald-50 font-semibold text-emerald-950'
                              : interactive
                                ? 'text-slate-900 hover:bg-emerald-50/70'
                                : 'text-slate-900'
                          }`}
                        >
                          <span
                            className={`shrink-0 font-bold ${
                              isCorrectShown ? 'text-emerald-800' : 'text-slate-900'
                            }`}
                          >
                            {opt.label})
                          </span>
                          <span>
                            {opt.text}
                            {showAnswerKey && !opt.isCorrect && opt.misconceptionId && (
                              <span className="ml-1 rounded bg-rose-100 px-1 text-[9.5px] font-semibold text-rose-800">
                                {opt.misconceptionId}
                              </span>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ol>

          {/* Optik Cevap Formu (OMR) */}
          <OpticalForm items={effectiveItems} showAnswerKey={showAnswerKey} />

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
