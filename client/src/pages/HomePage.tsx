import { useEffect, useState, type FormEvent } from 'react';
import { api, type ObjectiveSummary, type TicketListItem } from '../api.js';

interface Props {
  navigate: (hash: string) => void;
}

export function HomePage({ navigate }: Props) {
  const [objectives, setObjectives] = useState<ObjectiveSummary[]>([]);
  const [tickets, setTickets] = useState<TicketListItem[]>([]);
  const [objectiveId, setObjectiveId] = useState('');
  const [classLabel, setClassLabel] = useState('6-B');
  const [studentCount, setStudentCount] = useState(30);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.listObjectives(), api.listTickets()])
      .then(([objs, tks]) => {
        if (cancelled) return;
        setObjectives(objs);
        setTickets(tks);
        if (objs.length > 0) setObjectiveId(objs[0].id);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Veriler yüklenemedi.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const ticket = await api.createTicket({
        objectiveId,
        classLabel: classLabel.trim(),
        studentCount: Number(studentCount),
      });
      navigate(`#/tickets/${ticket.id}/print`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz oluşturulamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: number) {
    setError(null);
    setDeletingId(id);
    try {
      await api.deleteTicket(id);
      setTickets((prev) => prev.filter((t) => t.id !== id));
      setConfirmDeleteId((cur) => (cur === id ? null : cur));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz silinemedi.');
    } finally {
      setDeletingId(null);
    }
  }

  const selectedObj = objectives.find((o) => o.id === objectiveId);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Sade ve kompakt üst başlık */}
      <section className="rounded-2xl border border-black/5 bg-white px-5 py-4 shadow-xs sm:px-6 sm:py-5 dark:border-white/10 dark:bg-[#111827]">
        <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl dark:text-white">
          Sınıfındaki <span className="text-rose-600 dark:text-rose-400">yüksek güvenli yanlışları</span> 5 dakikada gör
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Cihazsız A4 quiz oluştur, optik veya klavyeyle gir; ertesi ders için öncelikli müdahale kartın hazır olsun.
        </p>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        {/* Yeni quiz formu */}
        <section className="rounded-2xl border border-black/5 bg-white p-6 shadow-xs lg:col-span-3 dark:border-white/10 dark:bg-[#111827]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Yeni Tanılama Quizi Oluştur</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Kazanımı ve sınıf mevcudunu seçin; yazdırılabilir A4 değerlendirme ve optik kâğıdı anında hazırlanır.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('#/objectives/new')}
              className="shrink-0 rounded-lg border border-black/10 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-white/15 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              + Yeni Kazanım Ekle
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="objective" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Kazanım
              </label>
              <select
                id="objective"
                value={objectiveId}
                onChange={(e) => setObjectiveId(e.target.value)}
                disabled={loading || objectives.length === 0}
                className="mt-1.5 w-full rounded-xl border border-black/10 bg-white px-3 py-2.5 text-sm text-slate-900 transition focus:border-slate-900 focus:outline-none dark:border-white/15 dark:bg-slate-900 dark:text-white dark:focus:border-white/50"
              >
                {objectives.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.grade}. Sınıf {o.subject} · {o.code} — {o.title}
                  </option>
                ))}
              </select>
              {selectedObj && (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {selectedObj.diagnosticCount} ana tanılama sorusu · {selectedObj.misconceptionCount} kavram yanılgısı
                  · {selectedObj.transferCount} transfer tekrar sorusu
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="classLabel" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Sınıf / Şube
                </label>
                <input
                  id="classLabel"
                  type="text"
                  required
                  maxLength={40}
                  value={classLabel}
                  onChange={(e) => setClassLabel(e.target.value)}
                  placeholder="Örn. 6-B"
                  className="mt-1.5 w-full rounded-xl border border-black/10 bg-white px-3 py-2.5 text-sm text-slate-900 transition focus:border-slate-900 focus:outline-none dark:border-white/15 dark:bg-slate-900 dark:text-white dark:focus:border-white/50"
                />
              </div>

              <div>
                <label htmlFor="studentCount" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Sınıf Mevcudu (Yoklama No 1–N)
                </label>
                <input
                  id="studentCount"
                  type="number"
                  required
                  min={1}
                  max={60}
                  value={studentCount}
                  onChange={(e) => setStudentCount(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-black/10 bg-white px-3 py-2.5 text-sm text-slate-900 transition focus:border-slate-900 focus:outline-none dark:border-white/15 dark:bg-slate-900 dark:text-white dark:focus:border-white/50"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !objectiveId}
              className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
            >
              {submitting ? 'Oluşturuluyor...' : 'Quiz Oluştur ve A4 Kâğıdı Hazırla →'}
            </button>
          </form>
        </section>

        {/* Mevcut quizler */}
        <section className="rounded-2xl border border-black/5 bg-white p-6 shadow-xs lg:col-span-2 dark:border-white/10 dark:bg-[#111827]">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Mevcut Quizler</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Demo sınıfını inceleyebilir veya önceki quizlere dönebilirsiniz.
          </p>

          {loading ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Yükleniyor...</p>
          ) : tickets.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Henüz quiz yok.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {tickets.map((t) => {
                const isConfirming = confirmDeleteId === t.id;
                const isDeleting = deletingId === t.id;
                return (
                  <li
                    key={t.id}
                    className="rounded-xl border border-black/5 bg-slate-50/80 p-3.5 dark:border-white/10 dark:bg-slate-900/70"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-900 dark:text-white">{t.classLabel}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded-full border border-black/5 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-300">
                          {t.enteredStudents}/{t.studentCount} öğrenci
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(isConfirming ? null : t.id)}
                          disabled={isDeleting}
                          title="Quizi sil"
                          aria-label={`${t.classLabel} quizini sil`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:text-slate-500 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            className="h-3.5 w-3.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M3 6h18" />
                            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                            <line x1="10" y1="11" x2="10" y2="17" />
                            <line x1="14" y1="11" x2="14" y2="17" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{t.objectiveTitle}</p>

                    {isConfirming ? (
                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/80 px-2.5 py-1.5 text-xs dark:border-rose-500/30 dark:bg-rose-950/40">
                        <span className="font-medium text-rose-900 dark:text-rose-200">Bu quiz silinsin mi?</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-md border border-black/10 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                          >
                            İptal
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDelete(t.id)}
                            className="rounded-md bg-rose-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            {isDeleting ? 'Siliniyor...' : 'Sil'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => navigate(`#/tickets/${t.id}/print`)}
                          className="rounded-lg border border-black/10 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          A4 Kâğıt
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`#/tickets/${t.id}/enter`)}
                          className="rounded-lg border border-black/10 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          Veri Girişi
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`#/tickets/${t.id}/dashboard`)}
                          className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
                        >
                          Karar Paneli
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
