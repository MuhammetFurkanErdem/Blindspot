import { useEffect, useState } from 'react';
import { api, type TicketDetail } from '../api.js';
import { PrintableSheet } from '../components/PrintableSheet.js';
import { ChevronRight, IosSwitch } from '../components/IosControls.js';

interface Props {
  ticketId: number;
  navigate: (hash: string) => void;
}

export function PrintTicketPage({ ticketId, navigate }: Props) {
  const [data, setData] = useState<TicketDetail | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .getTicket(ticketId)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Quiz yüklenemedi.');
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
    return <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Kâğıt hazırlanıyor...</div>;
  }

  return (
    <div className="space-y-5">
      {/* Üst aksiyon kartı — mobilde alt alta tam genişlik, masaüstünde sağa hizalı yan yana */}
      <div className="no-print ios-card mx-auto flex w-full max-w-[794px] flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="text-base font-bold text-slate-950 dark:text-white">
            {data.ticket.classLabel} — Kısa Quiz ({data.items.length} Soru)
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Doğrudan yazdırabilir veya PDF olarak kaydedebilirsin.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          <IosSwitch
            label="Cevap Anahtarı"
            checked={showKey}
            onChange={setShowKey}
            className="w-full sm:w-auto"
          />
          <button
            type="button"
            onClick={() => navigate(`#/tickets/${ticketId}/enter`)}
            className="btn-tinted w-full sm:w-auto"
          >
            <span>Cevapları Gir</span>
            <ChevronRight />
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-primary w-full sm:w-auto"
          >
            Yazdır / PDF Kaydet
          </button>
        </div>
      </div>

      {/* Kâğıt önizlemesi dış sarmalayıcısı: rounded-2xl + yumuşak gölge (yazdırmada sıfırlanır) */}
      <div className="mx-auto w-full max-w-[794px] rounded-2xl shadow-[0_12px_36px_rgba(15,23,42,0.1)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.45)] print:rounded-none print:shadow-none">
        <PrintableSheet
          title="Kısa Quiz"
          ticket={data.ticket}
          objective={data.objective}
          items={data.items}
          showAnswerKey={showKey}
        />
      </div>
    </div>
  );
}
