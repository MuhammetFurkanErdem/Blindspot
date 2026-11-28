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
    return <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Transfer tekrar kâğıdı hazırlanıyor...</div>;
  }

  const scheduledDate = new Date(data.scheduledFor).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const subtitle =
    data.reason === 'oncelik'
      ? `Hedeflenen yanılgılar (farklı bağlamlarda transfer kontrolü): ${data.targetMisconceptions.map((m) => m.id).join(', ')}`
      : 'Genel pekiştirme — farklı bağlamlarda kalıcılık kontrolü';

  return (
    <div className="space-y-5">
      <div className="no-print mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/5 bg-white/80 px-4 py-3 shadow-xs backdrop-blur-md dark:border-white/10 dark:bg-slate-900/75">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            2 Gün Sonrası Transfer Tekrar Kâğıdı ({data.items.length} Soru)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Planlanan tarih: <strong className="text-slate-700 dark:text-slate-200">{scheduledDate}</strong> ·{' '}
            {data.reason === 'oncelik'
              ? `Öncelikli yanılgılar: ${data.targetMisconceptions.map((m) => `${m.id} (${m.title})`).join(' · ')}`
              : 'Genel pekiştirme'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`#/tickets/${ticketId}/dashboard`)}
            className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            ← Karar Paneline Dön
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-black/10 bg-white/70 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800">
            <input
              type="checkbox"
              checked={showKey}
              onChange={(e) => setShowKey(e.target.checked)}
              className="rounded border-slate-300"
            />
            Cevap Anahtarı
          </label>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
          >
            Yazdır / PDF Kaydet
          </button>
        </div>
      </div>

      <PrintableSheet
        title="Transfer Tekrar Kâğıdı (2 Gün Sonra)"
        subtitle={subtitle}
        ticket={data.ticket}
        objective={data.objective}
        items={data.items}
        dateLabel={scheduledDate}
        showAnswerKey={showKey}
      />
    </div>
  );
}
