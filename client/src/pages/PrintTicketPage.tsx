import { useEffect, useState } from 'react';
import { api, type TicketDetail } from '../api.js';
import { PrintableSheet } from '../components/PrintableSheet.js';

interface Props {
  ticketId: number;
  navigate: (hash: string) => void;
}

export function PrintTicketPage({ ticketId, navigate }: Props) {
  const [data, setData] = useState<TicketDetail | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getTicket(ticketId)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Bilet yüklenemedi.'));
  }, [ticketId]);

  if (error) {
    return <div className="mx-auto max-w-3xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>;
  }
  if (!data) return <div className="py-12 text-center text-sm text-slate-500">Kâğıt hazırlanıyor...</div>;

  return (
    <div className="space-y-5">
      {/* Yazdırma dışı kontrol çubuğu */}
      <div className="no-print mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div>
          <div className="text-sm font-semibold text-slate-900">
            {data.ticket.classLabel} — Tanılama Çıkış Bileti ({data.items.length} Soru)
          </div>
          <p className="text-xs text-slate-500">
            Tarayıcının yazdırma penceresinden doğrudan yazdırabilir veya &ldquo;PDF olarak kaydet&rdquo; seçebilirsiniz.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <input
              type="checkbox"
              checked={showKey}
              onChange={(e) => setShowKey(e.target.checked)}
              className="rounded border-slate-300"
            />
            Cevap Anahtarı (Öğretmen)
          </label>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Yazdır / PDF Kaydet
          </button>
          <button
            type="button"
            onClick={() => navigate(`#/tickets/${ticketId}/enter`)}
            className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Veri Girişine Geç →
          </button>
        </div>
      </div>

      <PrintableSheet
        title="Kısa Tanılama Bileti"
        ticket={data.ticket}
        objective={data.objective}
        items={data.items}
        showAnswerKey={showKey}
      />
    </div>
  );
}
