import { useEffect, useState } from 'react';
import { api, type RetestPayload } from '../api.js';
import type { OptionLabel } from '../../../shared/types.js';
import { PrintableSheet } from '../components/PrintableSheet.js';
import { BtnSpinner, IosSwitch } from '../components/IosControls.js';
import { PageHeader } from '../components/PageHeader.js';

interface Props {
  ticketId: number;
  navigate: (hash: string) => void;
}

export function RetestPrintPage({ ticketId }: Props) {
  const [data, setData] = useState<RetestPayload | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [editingKey, setEditingKey] = useState(false);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, OptionLabel>>({});
  const [savingKey, setSavingKey] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setEditingKey(false);
    setDraftAnswers({});
    setSaveNotice(null);
    setSaveError(null);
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

  function handleToggleKey(next: boolean) {
    setShowKey(next);
    if (!next) {
      setEditingKey(false);
      setDraftAnswers({});
      setSaveError(null);
    }
  }

  function startEditingKey() {
    if (!data) return;
    const initial: Record<string, OptionLabel> = {};
    for (const item of data.items) {
      const correct = item.options.find((o) => o.isCorrect)?.label;
      if (correct) initial[item.id] = correct;
    }
    setDraftAnswers(initial);
    setSaveNotice(null);
    setSaveError(null);
    setEditingKey(true);
  }

  function cancelEditingKey() {
    setEditingKey(false);
    setDraftAnswers({});
    setSaveError(null);
  }

  function handleSelectAnswer(itemId: string, label: OptionLabel) {
    setDraftAnswers((prev) => ({ ...prev, [itemId]: label }));
  }

  async function saveAnswerKey() {
    if (!data) return;
    const updates: { itemId: string; correctOptionLabel: OptionLabel }[] = [];
    for (const item of data.items) {
      const current = item.options.find((o) => o.isCorrect)?.label;
      const next = draftAnswers[item.id];
      if (next && next !== current) {
        updates.push({ itemId: item.id, correctOptionLabel: next });
      }
    }
    if (updates.length === 0) {
      setEditingKey(false);
      setDraftAnswers({});
      return;
    }

    setSavingKey(true);
    setSaveError(null);
    try {
      const res = await api.updateAnswerKey(data.objective.id, updates);
      const byId = new Map(res.items.map((it) => [it.id, it]));
      setData((prev) =>
        prev
          ? { ...prev, items: prev.items.map((it) => byId.get(it.id) ?? it) }
          : prev
      );
      setEditingKey(false);
      setDraftAnswers({});
      setSaveNotice('Cevap anahtarı güncellendi. Sonuçlar yeni anahtara göre hesaplanacak.');
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Cevap anahtarı kaydedilemedi.');
    } finally {
      setSavingKey(false);
    }
  }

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
      <PageHeader
        noPrint
        eyebrow={`${data.objective.grade}. Sınıf ${data.objective.subject} · ${data.objective.code}`}
        title={`${data.ticket.classLabel} — Tekrar Kâğıdı`}
        meta={`${data.items.length} Soru · ${scheduledDate}`}
        mobileColumns={editingKey ? 2 : 1}
        toggle={
          <IosSwitch
            label="Cevap Anahtarı"
            checked={showKey}
            onChange={handleToggleKey}
            className="min-h-10 w-full px-0 py-0 lg:w-auto [&_span]:text-[13px]"
          />
        }
        leadingAction={
          showKey && !editingKey ? (
            <button
              type="button"
              onClick={startEditingKey}
              className="btn-glass btn-bar no-print print:hidden w-full lg:w-auto"
            >
              Cevap Anahtarını Düzenle
            </button>
          ) : undefined
        }
        actions={
          editingKey ? (
            <>
              <button
                type="button"
                disabled={savingKey}
                onClick={cancelEditingKey}
                className="btn-glass btn-bar no-print print:hidden w-full lg:w-auto"
              >
                İptal
              </button>
              <button
                type="button"
                disabled={savingKey}
                data-loading={savingKey ? 'true' : undefined}
                onClick={() => void saveAnswerKey()}
                className="btn-primary btn-bar no-print print:hidden w-full lg:w-auto"
              >
                {savingKey && <BtnSpinner />}
                <span className="btn-label">Değişiklikleri Kaydet</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-primary btn-bar w-full lg:w-auto"
            >
              Yazdır / PDF
            </button>
          )
        }
        footer={
          data.reason === 'oncelik' && data.targetMisconceptions.length > 0 ? (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Sınanan yanılgılar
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
          ) : undefined
        }
      />

      {editingKey && (
        <div className="no-print print:hidden mx-auto max-w-[794px] rounded-xl border border-emerald-200/90 bg-emerald-50/85 px-4 py-2.5 text-xs text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-950/35 dark:text-emerald-200">
          Düzenleme modu açık: Her sorunun doğru şıkkını değiştirmek için şık satırına veya sağ üstteki{' '}
          <strong>A–D</strong> butonlarına tıklayın, ardından <strong>Değişiklikleri Kaydet</strong>&apos;e basın.
        </div>
      )}

      {saveError && (
        <div className="no-print print:hidden mx-auto max-w-[794px] rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
          {saveError}
        </div>
      )}

      {saveNotice && !editingKey && (
        <div className="no-print print:hidden mx-auto flex max-w-[794px] items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{saveNotice}</span>
          <button
            type="button"
            onClick={() => setSaveNotice(null)}
            className="shrink-0 text-emerald-700 hover:text-emerald-950 dark:text-emerald-300 dark:hover:text-white"
          >
            Kapat
          </button>
        </div>
      )}

      <div className="mx-auto w-full max-w-[794px] rounded-2xl shadow-[0_12px_36px_rgba(15,23,42,0.1)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.45)] print:rounded-none print:shadow-none">
        <PrintableSheet
          title="Tekrar Kâğıdı (2 Gün Sonra)"
          subtitle={teacherSubtitle}
          ticket={data.ticket}
          objective={data.objective}
          items={data.items}
          dateLabel={scheduledDate}
          showAnswerKey={showKey}
          editingAnswerKey={editingKey}
          draftAnswers={draftAnswers}
          onSelectAnswer={handleSelectAnswer}
        />
      </div>
    </div>
  );
}
