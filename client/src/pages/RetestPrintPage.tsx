import { useEffect, useState } from 'react';
import { api, type RetestPayload } from '../api.js';
import { PrintableSheet } from '../components/PrintableSheet.js';
import { ChevronLeft, IosSwitch } from '../components/IosControls.js';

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
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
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

  const teacherSubtitle = showKey
    ? data.reason === 'oncelik'
      ? `Sınanan yanılgılar: ${data.targetMisconceptions.map((m) => m.title).join(' · ')}`
      : 'Genel pekiştirme — farklı bağlamlarda kalıcılık kontrolü'
    : undefined;

  return (
    <div className="space-y-5">
      <div className="no-print ios-card mx-auto w-full max-w-[794px] space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-base font-bold text-slate-950 dark:text-white">
              Tekrar Kâğıdı (2 Gün Sonra) · {data.items.length} Soru
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Planlanan tarih: <strong className="text-slate-900 dark:text-white">{scheduledDate}</strong> · Doğrudan
              yazdırabilir veya PDF olarak kaydedebilirsin.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={() => navigate(`#/tickets/${ticketId}/dashboard`)}
              className="btn-glass w-full sm:w-auto"
            >
              <ChevronLeft />
              <span>Sonuçlara Dön</span>
            </button>
            <IosSwitch
              label="Cevap Anahtarı"
              checked={showKey}
              onChange={setShowKey}
              className="w-full sm:w-auto"
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-primary w-full sm:w-auto"
            >
              Yazdır / PDF Kaydet
            </button>
          </div>
        </div>

        {/* Bu tekrarda sınanan yanılgılar */}
        {data.reason === 'oncelik' && data.targetMisconceptions.length > 0 && (
          <div className="border-t border-slate-200/80 pt-3.5 dark:border-white/10">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Bu tekrarda sınanan yanılgılar
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {data.targetMisconceptions.map((m) => (
                <span
                  key={m.id}
                  className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200"
                >
                  {m.title}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mx-auto w-full max-w-[794px] rounded-2xl shadow-[0_12px_36px_rgba(15,23,42,0.1)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.45)] print:rounded-none print:shadow-none">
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
    </div>
  );
}
