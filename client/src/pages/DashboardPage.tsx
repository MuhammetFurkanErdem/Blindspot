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
  WRONG_SURE: { cls: 'bg-rose-600 text-white font-bold', short: 'KN', label: 'Yanlış + Emin (Kör Nokta)' },
  WRONG_UNSURE: { cls: 'bg-amber-300 text-amber-950 font-semibold', short: 'YE', label: 'Yanlış + Emin Değil' },
  CORRECT_UNSURE: { cls: 'bg-emerald-200 text-emerald-950 font-semibold', short: 'DE', label: 'Doğru + Emin Değil' },
  CORRECT_SURE: { cls: 'bg-emerald-700 text-white font-semibold', short: 'D+', label: 'Doğru + Emin' },
  OTHER: { cls: 'bg-slate-200 text-slate-600', short: '·', label: 'Başka yanılgı' },
  EMPTY: { cls: 'bg-slate-100 text-slate-400', short: '—', label: 'Yanıt yok' },
};

const pct = (x: number) => `%${Math.round(x * 100)}`;

export function DashboardPage({ ticketId, navigate }: Props) {
  const [data, setData] = useState<TicketAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('ALL');
  const [mapMode, setMapMode] = useState<MapMode>('misconception');
  const [expandedMis, setExpandedMis] = useState<string | null>(null);

  // Opsiyonel AI taslak durumu
  const [aiLoading, setAiLoading] = useState<SuggestKind | null>(null);
  const [aiResult, setAiResult] = useState<SuggestResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    setAiResult(null);
    setAiError(null);
    api
      .getAnalytics(ticketId)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Analiz yüklenemedi.'));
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
    return <div className="mx-auto max-w-3xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>;
  }
  if (!data) return <div className="py-12 text-center text-sm text-slate-500">Analiz hesaplanıyor...</div>;

  if (data.summary.answeredCount === 0) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-lg font-bold text-slate-900">{data.ticket.classLabel} — Henüz yanıt girilmedi</h1>
        <p className="mt-2 text-sm text-slate-600">
          Karar panelini ve ısı haritasını görmek için öğrenci kâğıtlarını hızlı veri giriş ekranından girin veya demo
          sınıfını yükleyin.
        </p>
        <button
          type="button"
          onClick={() => navigate(`#/tickets/${ticketId}/enter`)}
          className="mt-5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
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
      {/* Başlık + Tekrar Kâğıdı CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {data.objective.grade}. Sınıf {data.objective.subject} · {data.objective.code}
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {data.ticket.classLabel} — Öğretmen Karar Paneli
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate(`#/tickets/${ticketId}/enter`)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Yanıtları Düzenle
          </button>
          <button
            type="button"
            onClick={() => navigate(`#/tickets/${ticketId}/retest`)}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            3 Soruluk Transfer Tekrar Kâğıdı (PDF) →
          </button>
        </div>
      </div>

      {/* KPI Şeridi */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">Katılım</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{summary.studentCount}</div>
          <div className="text-[11px] text-slate-500">{summary.answeredCount} toplam yanıt</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">Doğru Oranı</div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">{pct(summary.correctRate)}</div>
          <div className="text-[11px] text-slate-500">
            {summary.stateCounts.CORRECT_SURE} emin · {summary.stateCounts.CORRECT_UNSURE} emin değil
          </div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
          <div className="text-xs font-semibold text-rose-700">Kör Nokta Oranı</div>
          <div className="mt-1 text-2xl font-bold text-rose-700">{pct(summary.blindSpotRate)}</div>
          <div className="text-[11px] text-rose-700/80">{summary.stateCounts.WRONG_SURE} yüksek güvenli yanlış</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">Acil Müdahale Grubu</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{data.urgentGroup.length}</div>
          <div className="text-[11px] text-slate-500">Baskın yanılgıda emin yanlış</div>
        </div>
      </section>

      {/* Öncelikli Karar Kartı */}
      {dom ? (
        <section className="rounded-2xl border-2 border-rose-500/80 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                Öncelikli Karar Kartı · Ertesi Dersin İlk 5 Dakikası
              </span>
              <h2 className="mt-2.5 text-xl font-bold text-slate-950">
                {dom.id}: {dom.title}
              </h2>
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-700">
                <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                  Etkilenen: <strong>{dom.affectedCount}/{summary.studentCount}</strong> ({pct(dom.prevalence)})
                </span>
                <span className="rounded-lg bg-rose-100 px-2.5 py-1 text-rose-900">
                  Yüksek güvenli yanlış: <strong>{dom.blindSpotCount} yanıt</strong> ({dom.blindSpotStudents.length} öğrenci)
                </span>
                <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-indigo-900">
                  Öncelik Skoru: <strong>{dom.priorityScore.toFixed(2)}</strong> (yaygınlık × ort. güven {pct(dom.avgConfidence)})
                </span>
              </div>
            </div>
          </div>

          {/* 5 dakikalık somut etkinlik */}
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                5 Dakikalık Müdahale Kartı: {dom.interventionTitle}
              </h3>
              <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                {dom.interventionMinutes} dk
              </span>
            </div>
            <ol className="mt-3 space-y-2 text-sm text-slate-800">
              {dom.interventionSteps.map((step, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-800">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Acil müdahale yoklama numaraları */}
          {data.urgentGroup.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-rose-800">Önce kontrol edilecek yoklama numaraları:</span>
              {data.urgentGroup.map((no) => (
                <span key={no} className="rounded-md bg-rose-100 px-2 py-0.5 font-mono font-bold text-rose-900">
                  #{no}
                </span>
              ))}
            </div>
          )}

          {/* Opsiyonel AI yardımcı */}
          <div className="mt-5 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                Opsiyonel Yardımcı — öğretmenin onayına sunulacak taslak üretir:
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={aiLoading !== null}
                  onClick={() => requestAiDraft(dom.id, 'activity')}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                >
                  {aiLoading === 'activity' ? 'Üretiliyor...' : '✨ Alternatif 5 dk Etkinlik Taslağı'}
                </button>
                <button
                  type="button"
                  disabled={aiLoading !== null}
                  onClick={() => requestAiDraft(dom.id, 'question')}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                >
                  {aiLoading === 'question' ? 'Üretiliyor...' : '✨ Ek Soru Taslağı'}
                </button>
              </div>
            </div>

            {aiError && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{aiError}</div>
            )}

            {aiResult && (
              <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-900">{aiResult.draft.title}</div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-900">
                      {aiResult.source === 'ai' ? 'AI Taslağı' : 'Hazır Şablon (Fallback)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAiResult(null)}
                      className="text-slate-500 hover:text-slate-800"
                    >
                      Kapat ✕
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-[11px] italic text-slate-600">{aiResult.notice}</p>
                {aiResult.draft.steps && (
                  <ol className="mt-2 list-decimal space-y-1 pl-4 text-slate-800">
                    {aiResult.draft.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                )}
                {aiResult.draft.stem && (
                  <div className="mt-2 space-y-1.5 text-slate-800">
                    <p className="font-medium">{aiResult.draft.stem}</p>
                    {aiResult.draft.options && (
                      <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {aiResult.draft.options.map((o) => (
                          <li
                            key={o.label}
                            className={`rounded px-2 py-1 ${o.isCorrect ? 'bg-emerald-100 font-semibold text-emerald-950' : 'bg-white'}`}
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
        <section className="rounded-2xl border-2 border-emerald-500 bg-emerald-50/50 p-6">
          <h2 className="text-lg font-bold text-emerald-950">Harika! Bu biletle tespit edilen kavram yanılgısı yok.</h2>
          <p className="mt-1 text-sm text-emerald-800">
            Sınıf hedef kazanımı kavramış görünüyor. 2 gün sonrası için genel pekiştirme amaçlı 3 soruluk transfer tekrar
            kâğıdını yazdırabilirsiniz.
          </p>
        </section>
      )}

      {/* Tüm kavram yanılgıları öncelik sıralaması */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Kavram Yanılgısı Öncelik Sıralaması</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Deterministik formül: <code className="rounded bg-slate-100 px-1">Öncelik Skoru = Yaygınlık × Ortalama Güven</code>
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Yanılgı</th>
                <th className="py-2 px-2 text-right">Etkilenen</th>
                <th className="py-2 px-2 text-right">Ort. Güven</th>
                <th className="py-2 px-2 text-right">Kör Nokta</th>
                <th className="py-2 px-2 text-right">Öncelik Skoru</th>
                <th className="py-2 pl-2 text-right">Müdahale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.misconceptions.map((m) => (
                <tr key={m.id} className="align-top">
                  <td className="py-2.5 pr-3 font-mono font-bold text-slate-500">{m.rank}</td>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-slate-900">
                      {m.id} — {m.title}
                    </div>
                    {expandedMis === m.id && (
                      <div className="mt-2 rounded-lg bg-slate-50 p-3 text-slate-700">
                        <div className="font-semibold text-slate-900">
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
                  <td className="py-2.5 px-2 text-right font-mono">
                    {m.affectedCount} ({pct(m.prevalence)})
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono">{pct(m.avgConfidence)}</td>
                  <td className="py-2.5 px-2 text-right font-mono font-semibold text-rose-700">{m.blindSpotCount}</td>
                  <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-900">{m.priorityScore.toFixed(2)}</td>
                  <td className="py-2.5 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => setExpandedMis(expandedMis === m.id ? null : m.id)}
                      className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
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
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Sınıf Isı Haritası</h2>
            <p className="text-xs text-slate-500">Yalnızca yoklama numaraları gösterilir — kişisel veri yoktur.</p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMapMode('misconception')}
              className={`rounded-md px-3 py-1 font-semibold ${
                mapMode === 'misconception' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Yanılgıya Göre
            </button>
            <button
              type="button"
              onClick={() => setMapMode('item')}
              className={`rounded-md px-3 py-1 font-semibold ${
                mapMode === 'item' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Soruya Göre
            </button>
          </div>
        </div>

        {/* Renk açıklaması */}
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-700">
          {(['WRONG_SURE', 'WRONG_UNSURE', 'CORRECT_UNSURE', 'CORRECT_SURE'] as ResponseState[]).map((st) => (
            <span key={st} className="inline-flex items-center gap-1.5">
              <span className={`inline-block h-3.5 w-3.5 rounded ${CELL_STYLE[st].cls}`} />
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
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                filter === k
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Filtrelenen grup yoklama numaraları özeti */}
        {filter !== 'ALL' && (
          <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <span className="font-semibold">Seçili grup ({filteredStudents.length}): </span>
            {filteredStudents.length === 0 ? (
              <span className="text-slate-500">Bu grupta öğrenci yok.</span>
            ) : (
              filteredStudents.map((n) => `#${n}`).join(', ')
            )}
          </div>
        )}

        {/* Isı haritası tablosu */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-center text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                <th className="px-2.5 py-2 text-left font-semibold">No</th>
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
            <tbody className="divide-y divide-slate-100">
              {data.heatmap.students.map((studentNo, rIdx) => {
                if (!filteredSet.has(studentNo)) return null;
                const st = data.students[rIdx];
                return (
                  <tr key={studentNo} className="hover:bg-slate-50/70">
                    <td className="px-2.5 py-1.5 text-left font-mono font-semibold text-slate-800">#{studentNo}</td>
                    {mapMode === 'misconception'
                      ? data.heatmap.cells[rIdx].map((cell, cIdx) => {
                          const meta = CELL_STYLE[cell];
                          return (
                            <td key={cIdx} className="p-1">
                              <span
                                title={meta.label}
                                className={`inline-flex h-7 w-12 items-center justify-center rounded text-[11px] ${meta.cls}`}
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
                                <span className="inline-flex h-7 w-12 items-center justify-center rounded bg-slate-100 text-slate-400">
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
                    <td className="px-2.5 py-1.5 text-right font-mono text-slate-700">
                      {st.correct}/{st.answered}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono font-bold text-rose-700">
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
