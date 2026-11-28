import { useEffect, useState } from 'react';
import { api, type RetestPayload } from '../api.js';
import { PrintableSheet } from '../components/PrintableSheet.js';

interface Props {
  ticketId: number;
  navigate: (hash: string) => void;
}

export function RetestPrintPage({ ticketId, navigate }: Props) {
  const [data, setData] = useState<RetestPayload | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .getRetest(ticketId)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Tekrar kâğıdı oluşturulamadı.');
      });
    return () => {
      cancelled = true;
    };
  }, [ticketId]);

  if (error) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
        {error}
      </div>
    );
  }
  if (!data) {
    return <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Tekrar kâğıdı hazırlanıyor...</div>;
  }

  const scheduledDate = new Date(data.scheduledFor).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  // Öğretmen bilgisi öğrenciye ipucu vermemeli: yalnızca Cevap Anahtarı açıkken kâğıtta gösterilir
  const teacherSubtitle = showKey
    ? data.reason === 'oncelik'
      ? `Sınanan yanılgılar: ${data.targetMisconceptions.map((m) => m.title).join(' · ')}`
      : 'Genel pekiştirme — farklı bağlamlarda kalıcılık kontrolü'
    : undefined;

  return (
    <div className="space-y-5">
      <div className="no-print mx-auto w-full max-w-[794px] space-y-3 rounded-2xl border border-slate-200/80 bg-white/85 px-4 py-3.5 shadow-xs backdrop-blur-md dark:border-white/10 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-950 dark:text-white">
              Tekrar Kâğıdı (2 Gün Sonra) · {data.items.length} Soru
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Planlanan tarih: <strong className="text-slate-900 dark:text-white">{scheduledDate}</strong> · Doğrudan
              yazdırabilir veya PDF olarak kaydedebilirsin.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(`#/tickets/${ticketId}/dashboard`)}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:min-h-0 dark:border-white/15 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              ← Sonuçlara Dön
            </button>
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:min-h-0 dark:border-white/15 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
              <input
                type="checkbox"
                checked={showKey}
                onChange={(e) => setShowKey(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-rose-600"
              />
              Cevap Anahtarı
            </label>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-700 sm:min-h-0 dark:bg-rose-600 dark:hover:bg-rose-500"
            >
              Yazdır / PDF Kaydet
            </button>
          </div>
        </div>

        {/* Bu tekrarda sınanan yanılgılar — M1/M2 kodu olmadan açık adlarıyla chip rozetler */}
        {data.reason === 'oncelik' && data.targetMisconceptions.length > 0 && (
          <div className="border-t border-slate-200/80 pt-3 dark:border-white/10">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Bu tekrarda sınanan yanılgılar
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {data.targetMisconceptions.map((m) => (
                <span
                  key={m.id}
                  className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200"
                >
                  {m.title}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <PrintableSheet
        title="Tekrar Kâğıdı (2 Gün Sonra)"
        subtitle={teacherSubtitle}
        ticket={data.ticket}
        objective={data.objective}
        items={data.items}
        dateLabel={scheduledDate}
        showAnswerKey={showKey}
      />
    </div>
  );
}
