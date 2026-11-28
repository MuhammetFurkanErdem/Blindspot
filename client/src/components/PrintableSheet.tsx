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

/**
 * A4 yazdırılabilir değerlendirme kâğıdı.
 * Hem 6 soruluk ana tanılama kâğıdı hem 3 soruluk transfer tekrar kâğıdı için kullanılır.
 * Öğrenci kişisel verisi istemez — yalnızca Yoklama No kutusu bulunur.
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
  const dateText =
    dateLabel ??
    new Date(ticket.createdAt).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

  return (
    <article className="print-sheet rounded-xl border border-slate-300 bg-white p-5 text-slate-950 shadow-sm sm:p-7 dark:border-slate-700">
      {/* Üst bilgi */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            {objective.grade}. Sınıf {objective.subject} · {objective.code}
          </div>
          <h1 className="mt-0.5 text-xl font-bold text-slate-950">{title}</h1>
          <p className="text-sm font-medium text-slate-700">{objective.title}</p>
          {subtitle && <p className="mt-0.5 text-xs text-slate-600">{subtitle}</p>}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">Yoklama No:</span>
            <div className="flex gap-1" aria-label="Yoklama numarası kutuları">
              <span className="inline-block h-7 w-7 rounded border-2 border-slate-900" />
              <span className="inline-block h-7 w-7 rounded border-2 border-slate-900" />
            </div>
          </div>
          <div className="text-xs text-slate-700">
            <span className="font-semibold">Sınıf:</span> {ticket.classLabel} &nbsp;|&nbsp;{' '}
            <span className="font-semibold">Tarih:</span> {dateText}
          </div>
          <div className="text-[11px] italic text-slate-500">
            Ad-soyad yazmayınız; yalnızca yoklama numaranızı yazınız.
          </div>
        </div>
      </header>

      {/* Öğrenci yönergesi */}
      <div className="mt-3 rounded border border-slate-400 bg-slate-50 px-3 py-2 text-xs text-slate-800">
        <strong>Yönerge:</strong> Her soruda doğru şıkkı ve yanıtınızdan ne kadar emin olduğunuzu (1: Emin değilim, 2:
        Kısmen eminim, 3: Eminim) sayfanın altındaki <strong>Optik Cevap Formu</strong>na koyu kalemle işaretleyiniz.
      </div>

      {/* Sorular */}
      <ol className="mt-3 space-y-2.5">
        {items.map((item, idx) => (
          <li key={item.id} className="print-question rounded-lg border border-slate-300 px-3 py-2">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-semibold leading-snug text-slate-950">
                <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  {idx + 1}
                </span>
                {item.stem}
              </p>
              {showAnswerKey && (
                <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                  {item.id} · {item.context}
                </span>
              )}
            </div>

            {item.figureSvg && (
              <div
                className="my-2 flex justify-center"
                // SVG yalnızca kendi doğrulanmış seed verimizden gelir.
                dangerouslySetInnerHTML={{ __html: item.figureSvg }}
              />
            )}

            {/* Şıklar */}
            <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {item.options.map((opt) => (
                <div
                  key={opt.label}
                  className={`flex items-start gap-2 rounded px-1.5 py-0.5 text-xs leading-snug ${
                    showAnswerKey && opt.isCorrect ? 'bg-emerald-50 font-semibold text-emerald-950' : 'text-slate-900'
                  }`}
                >
                  <span
                    className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${
                      showAnswerKey && opt.isCorrect
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-slate-800 text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </span>
                  <span>
                    {opt.text}
                    {showAnswerKey && opt.misconceptionId && (
                      <span className="ml-1 rounded bg-rose-100 px-1 text-[10px] font-semibold text-rose-800">
                        {opt.misconceptionId}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>

            {/* 3 kademeli güven şeridi */}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-dashed border-slate-300 pt-2 text-xs text-slate-800">
              <span className="font-semibold text-slate-900">Güvenim:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-900" />
                <span>1 — Emin değilim</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-900" />
                <span>2 — Kısmen eminim</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-900" />
                <span>3 — Eminim</span>
              </span>
            </div>
          </li>
        ))}
      </ol>

      {/* Optik Cevap Formu (OMR) */}
      <OpticalForm items={items} showAnswerKey={showAnswerKey} />

      {/* Alt bilgi */}
      <footer className="mt-4 flex items-center justify-between border-t border-slate-300 pt-2 text-[10px] text-slate-500">
        <span>Kör Nokta — Öğretmen Tanılama Kâğıdı (Bilet #{ticket.id})</span>
        <span>Kişisel veri içermez · Yalnızca Yoklama No</span>
      </footer>
    </article>
  );
}
