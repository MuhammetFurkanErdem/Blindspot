import { useEffect, useMemo, useState } from 'react';
import { api, type TicketAnalytics } from '../api.js';
import type { MatrixCellState, ResponseState } from '../../../shared/types.js';
import type { SuggestKind, SuggestResult } from '../../../server/ai.js';

interface Props {
  ticketId: number;
  navigate: (hash: string) => void;
}

type FilterKey = 'ALL' | 'URGENT' | ResponseState;
type MapMode = 'misconception' | 'item';

const CELL_STYLE: Record<MatrixCellState, { cls: string; short: string; label: string }> = {
  WRONG_SURE: {
    cls: 'bg-rose-600 text-white font-bold dark:bg-rose-600/90',
    short: 'KN',
    label: 'Yanlış + Emin (Kör Nokta)',
  },
  WRONG_UNSURE: {
    cls: 'bg-amber-300 text-amber-950 font-semibold dark:bg-amber-400/85 dark:text-slate-950',
    short: 'YE',
    label: 'Yanlış + Emin Değil',
  },
  CORRECT_UNSURE: {
    cls: 'bg-emerald-200 text-emerald-950 font-semibold dark:bg-emerald-400/35 dark:text-emerald-100',
    short: 'DE',
    label: 'Doğru + Emin Değil',
  },
  CORRECT_SURE: {
    cls: 'bg-emerald-700 text-white font-semibold dark:bg-emerald-600/90',
    short: 'D+',
    label: 'Doğru + Emin',
  },
  OTHER: {
    cls: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
    short: '·',
    label: 'Başka yanılgı',
  },
  EMPTY: {
    cls: 'bg-slate-100 text-slate-400 dark:bg-slate-900 dark:text-slate-600',
    short: '—',
    label: 'Yanıt yok',
  },
};

const pct = (x: number) => `%${Math.round(x * 100)}`;

export function DashboardPage({ ticketId, navigate }: Props) {
  const [data, setData] = useState<TicketAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('ALL');
  const [mapMode, setMapMode] = useState<MapMode>('misconception');
  const [expandedMis, setExpandedMis] = useState<string | null>(null);

  const [aiLoading, setAiLoading] = useState<SuggestKind | null>(null);
  const [aiResult, setAiResult] = useState<SuggestResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setAiResult(null);
    setAiError(null);
    setFilter('ALL');
    api
      .getAnalytics(ticketId)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Analiz yüklenemedi.');
      });
    return () => {
      cancelled = true;
    };
  }, [ticketId]);

  const filteredStudents = useMemo(() => {
    if (!data) return [];
    const all = data.heatmap.students;
    if (filter === 'ALL') return all;
    if (filter === 'URGENT') return data.urgentGroup;
    return data.studentGroups[filter];
  }, [data, filter]);

  const filteredSet = useMemo(() => new Set(filteredStudents), [filteredStudents]);

  async function requestAiDraft(misconceptionId: string, kind: SuggestKind) {
    setAiLoading(kind);
    setAiError(null);
    try {
      const res = await api.suggestAi({ ticketId, misconceptionId, kind });
      setAiResult(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Taslak üretilemedi.');
    } finally {
      setAiLoading(null);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
        {error}
      </div>
    );
  }
  if (!data) {
    return <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Analiz hesaplanıyor...</div>;
  }

  if (data.summary.answeredCount === 0) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-black/5 bg-white p-8 text-center shadow-xs dark:border-white/10 dark:bg-[#111827]">
        <h1 className="text-lg font-bold text-slate-900 dark:text-white">{data.ticket.classLabel} — Henüz yanıt girilmedi</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Karar panelini ve ısı haritasını görmek için öğrenci kâğıtlarını veri girişi ekranından girin, optik tarayın
          veya demo sınıfını yükleyin.
        </p>
        <button
          type="button"
          onClick={() => navigate(`#/tickets/${ticketId}/enter`)}
          className="mt-5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
        >
          Veri Girişine Git →
        </button>
      </div>
    );
  }

  const dom = data.dominantMisconception;
  const { summary } = data;

  return (
    <div className="space-y-6">
      {/* Başlık + Aksiyonlar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {data.objective.grade}. Sınıf {data.objective.subject} · {data.objective.code}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {data.ticket.classLabel} — Öğretmen Karar Paneli
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate(`#/tickets/${ticketId}/enter`)}
            className="rounded-lg border border-black/10 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Yanıtları Düzenle
          </button>
          <button
            type="button"
            onClick={() => navigate(`#/tickets/${ticketId}/retest`)}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
          >
            3 Soruluk Transfer Tekrar Kâğıdı (PDF) →
          </button>
        </div>
      </div>

      {/* 4 Özet Metrik Kartı — mobilde 2×2, masaüstünde 4×1 */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#111827]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Katılım</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{summary.studentCount}</div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{summary.answeredCount} toplam yanıt</div>
        </div>

        <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#111827]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Doğru Oranı</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400">
            {pct(summary.correctRate)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {summary.stateCounts.CORRECT_SURE} emin · {summary.stateCounts.CORRECT_UNSURE} emin değil
          </div>
        </div>

        <div className="rounded-2xl border border-rose-200/80 bg-rose-50/70 p-4 shadow-xs dark:border-rose-500/30 dark:bg-rose-950/30">
          <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">Kör Nokta Oranı</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-rose-700 dark:text-rose-400">
            {pct(summary.blindSpotRate)}
          </div>
          <div className="mt-0.5 text-[11px] text-rose-800/80 dark:text-rose-200/80">
            {summary.stateCounts.WRONG_SURE} emin yanlış / {summary.answeredCount} toplam yanıt
          </div>
        </div>

        <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#111827]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Acil Müdahale Grubu</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{data.urgentGroup.length}</div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Baskın yanılgıda emin yanlış</div>
        </div>
      </section>

      {/* Öncelikli Karar Kartı */}
      {dom ? (
        <section className="rounded-2xl border border-rose-300/90 bg-white p-5 shadow-xs sm:p-6 dark:border-rose-500/40 dark:bg-[#111827]">
          <div>
            <span className="inline-flex items-center rounded-full bg-rose-600 px-3 py-0.5 text-[11px] font-semibold tracking-wide text-white">
              Öncelikli Karar Kartı · Ertesi Dersin İlk 5 Dakikası
            </span>
            <h2 className="mt-2.5 text-lg font-bold tracking-tight text-slate-950 sm:text-xl dark:text-white">
              {dom.id}: {dom.title}
            </h2>
            <div className="mt-2.5 flex flex-wrap gap-2 text-xs">
              <span className="rounded-lg border border-black/5 bg-slate-50 px-2.5 py-1 text-slate-700 dark:border-white/10 dark:bg-slate-800/70 dark:text-slate-200">
                Etkilenen: <strong>{dom.affectedCount}/{summary.studentCount}</strong> ({pct(dom.prevalence)})
              </span>
              <span className="rounded-lg border border-rose-200/80 bg-rose-50 px-2.5 py-1 text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
                Yüksek güvenli yanlış: <strong>{dom.blindSpotCount} yanıt</strong> ({dom.blindSpotStudents.length} öğrenci)
              </span>
              <span className="rounded-lg border border-black/5 bg-slate-50 px-2.5 py-1 text-slate-700 dark:border-white/10 dark:bg-slate-800/70 dark:text-slate-200">
                Öncelik Skoru: <strong>{dom.priorityScore.toFixed(2)}</strong> (yaygınlık × ort. güven {pct(dom.avgConfidence)})
              </span>
            </div>
          </div>

          {/* 5 dakikalık somut etkinlik */}
          <div className="mt-5 rounded-xl border border-black/5 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                5 Dakikalık Müdahale Kartı: {dom.interventionTitle}
              </h3>
              <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white dark:bg-white dark:text-slate-950">
                {dom.interventionMinutes} dk
              </span>
            </div>
            <ol className="mt-3 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {dom.interventionSteps.map((step, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Acil müdahale yoklama numaraları */}
          {data.urgentGroup.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="mr-1 font-semibold text-rose-800 dark:text-rose-300">
                Önce kontrol edilecek yoklama numaraları:
              </span>
              {data.urgentGroup.map((no) => (
                <span
                  key={no}
                  className="rounded-md bg-rose-100 px-2 py-0.5 font-mono font-semibold text-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
                >
                  #{no}
                </span>
              ))}
            </div>
          )}

          {/* Opsiyonel taslak üretici */}
          <div className="mt-5 border-t border-black/5 pt-4 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Opsiyonel Yardımcı — öğretmenin onayına sunulacak taslak üretir:
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={aiLoading !== null}
                  onClick={() => requestAiDraft(dom.id, 'activity')}
                  className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {aiLoading === 'activity' ? 'Hazırlanıyor...' : 'Alternatif 5 dk Etkinlik Taslağı'}
                </button>
                <button
                  type="button"
                  disabled={aiLoading !== null}
                  onClick={() => requestAiDraft(dom.id, 'question')}
                  className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {aiLoading === 'question' ? 'Hazırlanıyor...' : 'Ek Soru Taslağı'}
                </button>
              </div>
            </div>

            {aiError && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
                {aiError}
              </div>
            )}

            {aiResult && (
              <div className="mt-3 rounded-xl border border-black/10 bg-slate-50 p-4 text-xs dark:border-white/10 dark:bg-slate-900/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900 dark:text-white">{aiResult.draft.title}</div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-black/10 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:border-white/10 dark:bg-slate-800 dark:text-slate-300">
                      {aiResult.source === 'ai' ? 'AI Taslağı' : 'Hazır Şablon (Fallback)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAiResult(null)}
                      className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    >
                      Kapat
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-[11px] italic text-slate-500 dark:text-slate-400">{aiResult.notice}</p>
                {aiResult.draft.steps && (
                  <ol className="mt-2 list-decimal space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                    {aiResult.draft.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                )}
                {aiResult.draft.stem && (
                  <div className="mt-2 space-y-1.5 text-slate-700 dark:text-slate-300">
                    <p className="font-medium text-slate-900 dark:text-white">{aiResult.draft.stem}</p>
                    {aiResult.draft.options && (
                      <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {aiResult.draft.options.map((o) => (
                          <li
                            key={o.label}
                            className={`rounded px-2 py-1 ${
                              o.isCorrect
                                ? 'bg-emerald-100 font-semibold text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-200'
                                : 'bg-white dark:bg-slate-800/70'
                            }`}
                          >
                            {o.label}) {o.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-emerald-300 bg-emerald-50/60 p-6 dark:border-emerald-500/40 dark:bg-emerald-950/30">
          <h2 className="text-lg font-bold text-emerald-950 dark:text-emerald-100">
            Bu biletle tespit edilen kavram yanılgısı yok.
          </h2>
          <p className="mt-1 text-sm text-emerald-800 dark:text-emerald-200/80">
            Sınıf hedef kazanımı kavramış görünüyor. 2 gün sonrası için genel pekiştirme amaçlı 3 soruluk transfer tekrar
            kâğıdını yazdırabilirsiniz.
          </p>
        </section>
      )}

      {/* Tüm kavram yanılgıları öncelik sıralaması */}
      <section className="rounded-2xl border border-black/5 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#111827]">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Kavram Yanılgısı Öncelik Sıralaması</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Deterministik formül:{' '}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            Öncelik Skoru = Yaygınlık × Ortalama Güven
          </code>
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead>
              <tr className="border-b border-black/5 text-slate-500 dark:border-white/10 dark:text-slate-400">
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Yanılgı</th>
                <th className="py-2 px-2 text-right">Etkilenen</th>
                <th className="py-2 px-2 text-right">Ort. Güven</th>
                <th className="py-2 px-2 text-right">Kör Nokta</th>
                <th className="py-2 px-2 text-right">Öncelik Skoru</th>
                <th className="py-2 pl-2 text-right">Müdahale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 dark:divide-white/5">
              {data.misconceptions.map((m) => (
                <tr key={m.id} className="align-top">
                  <td className="py-2.5 pr-3 font-mono font-bold text-slate-400">{m.rank}</td>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {m.id} — {m.title}
                    </div>
                    {expandedMis === m.id && (
                      <div className="mt-2 rounded-lg border border-black/5 bg-slate-50 p-3 text-slate-700 dark:border-white/10 dark:bg-slate-900/70 dark:text-slate-300">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {m.interventionTitle} ({m.interventionMinutes} dk)
                        </div>
                        <ol className="mt-1 list-decimal space-y-1 pl-4">
                          {m.interventionSteps.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300">
                    {m.affectedCount} ({pct(m.prevalence)})
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300">
                    {pct(m.avgConfidence)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono font-semibold text-rose-700 dark:text-rose-400">
                    {m.blindSpotCount}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-900 dark:text-white">
                    {m.priorityScore.toFixed(2)}
                  </td>
                  <td className="py-2.5 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => setExpandedMis(expandedMis === m.id ? null : m.id)}
                      className="rounded-md border border-black/10 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {expandedMis === m.id ? 'Gizle' : '5 dk Kart'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Sınıf Isı Haritası + Filtreli Öğrenci Grupları */}
      <section className="rounded-2xl border border-black/5 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Sınıf Isı Haritası</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Yalnızca yoklama numaraları gösterilir — kişisel veri yoktur.
            </p>
          </div>
          <div className="inline-flex rounded-full border border-black/5 bg-slate-100 p-0.5 text-xs dark:border-white/10 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMapMode('misconception')}
              className={`rounded-full px-3 py-1 font-medium transition-all ${
                mapMode === 'misconception'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Yanılgıya Göre
            </button>
            <button
              type="button"
              onClick={() => setMapMode('item')}
              className={`rounded-full px-3 py-1 font-medium transition-all ${
                mapMode === 'item'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Soruya Göre
            </button>
          </div>
        </div>

        {/* Renk ve kısaltma lejantı */}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-slate-700 dark:text-slate-300">
          {(['WRONG_SURE', 'WRONG_UNSURE', 'CORRECT_UNSURE', 'CORRECT_SURE'] as ResponseState[]).map((st) => (
            <span key={st} className="inline-flex items-center gap-1.5">
              <span
                className={`inline-flex h-5 min-w-7 items-center justify-center rounded px-1 font-mono text-[10px] ${CELL_STYLE[st].cls}`}
              >
                {CELL_STYLE[st].short}
              </span>
              <span>{CELL_STYLE[st].label}</span>
            </span>
          ))}
        </div>

        {/* Filtreli öğrenci grupları */}
        <div className="mt-4 flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', `Tümü (${data.heatmap.students.length})`],
              ['URGENT', `Acil Müdahale (${data.urgentGroup.length})`],
              ['WRONG_SURE', `Yanlış + Emin (${data.studentGroups.WRONG_SURE.length})`],
              ['WRONG_UNSURE', `Yanlış + Emin Değil (${data.studentGroups.WRONG_UNSURE.length})`],
              ['CORRECT_UNSURE', `Doğru + Emin Değil (${data.studentGroups.CORRECT_UNSURE.length})`],
              ['CORRECT_SURE', `Doğru + Emin (${data.studentGroups.CORRECT_SURE.length})`],
            ] as [FilterKey, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-all ${
                filter === k
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                  : 'border border-black/10 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {filter !== 'ALL' && (
          <div className="mt-3 rounded-lg border border-black/5 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-white/10 dark:bg-slate-900/70 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-white">Seçili grup ({filteredStudents.length}): </span>
            {filteredStudents.length === 0 ? (
              <span className="text-slate-500 dark:text-slate-400">Bu grupta öğrenci yok.</span>
            ) : (
              filteredStudents.map((n) => `#${n}`).join(', ')
            )}
          </div>
        )}

        {/* Isı haritası tablosu — mobilde yatay kaydırmalı + No sütunu sola sabit */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[460px] border-collapse text-center text-xs">
            <thead>
              <tr className="border-b border-black/5 bg-slate-50 text-slate-700 dark:border-white/10 dark:bg-slate-900/90 dark:text-slate-300">
                <th className="sticky left-0 z-10 border-r border-black/5 bg-slate-50 px-2.5 py-2 text-left font-semibold dark:border-white/10 dark:bg-slate-900">
                  No
                </th>
                {mapMode === 'misconception'
                  ? data.heatmap.misconceptionIds.map((id) => {
                      const m = data.misconceptions.find((x) => x.id === id);
                      return (
                        <th key={id} className="px-2 py-2 font-semibold" title={m?.title}>
                          {id}
                        </th>
                      );
                    })
                  : data.itemMatrix.itemIds.map((id, idx) => (
                      <th key={id} className="px-2 py-2 font-semibold">
                        S{idx + 1}
                      </th>
                    ))}
                <th className="px-2.5 py-2 text-right font-semibold">Doğru</th>
                <th className="px-2.5 py-2 text-right font-semibold">Kör Nokta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 dark:divide-white/5">
              {data.heatmap.students.map((studentNo, rIdx) => {
                if (!filteredSet.has(studentNo)) return null;
                const st = data.students[rIdx];
                return (
                  <tr key={studentNo} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="sticky left-0 z-10 border-r border-black/5 bg-white px-2.5 py-1.5 text-left font-mono font-semibold text-slate-800 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200">
                      #{studentNo}
                    </td>
                    {mapMode === 'misconception'
                      ? data.heatmap.cells[rIdx].map((cell, cIdx) => {
                          const meta = CELL_STYLE[cell];
                          return (
                            <td key={cIdx} className="p-1">
                              <span
                                title={meta.label}
                                className={`inline-flex h-7 w-12 items-center justify-center rounded font-mono text-[11px] ${meta.cls}`}
                              >
                                {meta.short}
                              </span>
                            </td>
                          );
                        })
                      : data.itemMatrix.cells[rIdx].map((cell, cIdx) => {
                          if (!cell) {
                            return (
                              <td key={cIdx} className="p-1">
                                <span className="inline-flex h-7 w-12 items-center justify-center rounded bg-slate-100 text-slate-400 dark:bg-slate-900 dark:text-slate-600">
                                  —
                                </span>
                              </td>
                            );
                          }
                          const meta = CELL_STYLE[cell.state];
                          return (
                            <td key={cIdx} className="p-1">
                              <span
                                title={`${meta.label}${cell.misconceptionId ? ` (${cell.misconceptionId})` : ''}`}
                                className={`inline-flex h-7 w-12 items-center justify-center rounded font-mono text-[11px] ${meta.cls}`}
                              >
                                {cell.option}
                                {cell.confidence}
                              </span>
                            </td>
                          );
                        })}
                    <td className="px-2.5 py-1.5 text-right font-mono text-slate-700 dark:text-slate-300">
                      {st.correct}/{st.answered}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono font-bold text-rose-700 dark:text-rose-400">
                      {st.blindSpots > 0 ? st.blindSpots : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
