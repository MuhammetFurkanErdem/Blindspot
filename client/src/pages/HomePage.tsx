import { useEffect, useState, type FormEvent } from 'react';
import { api, type ObjectiveSummary, type TicketListItem } from '../api.js';
import { BtnSpinner, ChevronRight, IosSelect } from '../components/IosControls.js';

interface Props {
  navigate: (hash: string) => void;
}

const DEMO_CLASS_LABEL = '6-A (Demo Sınıfı)';

export function HomePage({ navigate }: Props) {
  const [objectives, setObjectives] = useState<ObjectiveSummary[]>([]);
  const [tickets, setTickets] = useState<TicketListItem[]>([]);
  const [objectiveId, setObjectiveId] = useState('');
  const [classLabel, setClassLabel] = useState('');
  const [studentCount, setStudentCount] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [openingDemo, setOpeningDemo] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteObjId, setConfirmDeleteObjId] = useState<string | null>(null);
  const [deletingObjId, setDeletingObjId] = useState<string | null>(null);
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
    if (!classLabel.trim()) {
      setError('Lütfen bir sınıf / şube adı girin (ör. 6-B).');
      return;
    }
    const parsedCount = Number(studentCount);
    if (!studentCount.trim() || !Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 60) {
      setError('Öğrenci sayısı 1 ile 60 arasında olmalıdır.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const ticket = await api.createTicket({
        objectiveId,
        classLabel: classLabel.trim(),
        studentCount: parsedCount,
      });
      navigate(`#/tickets/${ticket.id}/print`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz oluşturulamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOpenDemo() {
    setError(null);
    const existingDemo = tickets.find(
      (t) => t.classLabel === DEMO_CLASS_LABEL || t.classLabel.toLocaleLowerCase('tr-TR').includes('demo')
    );
    if (existingDemo) {
      navigate(`#/tickets/${existingDemo.id}/dashboard`);
      return;
    }

    const targetObjId = objectiveId || objectives[0]?.id;
    if (!targetObjId) {
      setError('Demo sınıfı için kayıtlı konu bulunamadı.');
      return;
    }

    setOpeningDemo(true);
    try {
      const demo = await api.getDemoClass(targetObjId);
      const created = await api.createTicket({
        objectiveId: targetObjId,
        classLabel: DEMO_CLASS_LABEL,
        studentCount: demo.studentCount,
      });
      await api.saveResponses(created.id, demo.responses, true);
      navigate(`#/tickets/${created.id}/dashboard`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sınıfı açılamadı.');
    } finally {
      setOpeningDemo(false);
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

  async function handleDeleteObjective(id: string) {
    setError(null);
    setDeletingObjId(id);
    try {
      await api.deleteObjective(id);
      setObjectives((prev) => {
        const next = prev.filter((o) => o.id !== id);
        setObjectiveId((cur) => (cur === id ? (next[0]?.id ?? '') : cur));
        return next;
      });
      setTickets((prev) => prev.filter((t) => t.objectiveId !== id));
      setConfirmDeleteObjId((cur) => (cur === id ? null : cur));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kazanım kaldırılamadı.');
    } finally {
      setDeletingObjId(null);
    }
  }

  const selectedObj = objectives.find((o) => o.id === objectiveId);
  const linkedTicketCount = selectedObj ? tickets.filter((t) => t.objectiveId === selectedObj.id).length : 0;
  const hasDemoTicket = tickets.some(
    (t) => t.classLabel === DEMO_CLASS_LABEL || t.classLabel.toLocaleLowerCase('tr-TR').includes('demo')
  );

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {/* ANA İKİ KART */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* SOL KART: Yeni Kısa Quiz Hazırla */}
        <section className="ios-card lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
                Yeni Kısa Quiz Hazırla
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Konuyu ve öğrenci sayısını seç; yazdırılabilir quiz ve cevap kâğıdı hemen hazırlanır.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('#/objectives/new')}
              className="btn-tinted btn-sm shrink-0"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>Yeni Kazanım</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label htmlFor="objective" className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Konu / Kazanım
              </label>
              <div className="mt-1.5">
                <IosSelect
                  id="objective"
                  value={objectiveId}
                  onChange={(e) => {
                    setObjectiveId(e.target.value);
                    setConfirmDeleteObjId(null);
                  }}
                  disabled={loading || objectives.length === 0}
                >
                  {objectives.length === 0 ? (
                    <option value="">Kayıtlı kazanım yok</option>
                  ) : (
                    objectives.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.grade}. Sınıf {o.subject} · {o.code} — {o.title}
                      </option>
                    ))
                  )}
                </IosSelect>
              </div>
              {selectedObj ? (
                confirmDeleteObjId === selectedObj.id ? (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs dark:border-rose-500/30 dark:bg-rose-950/40">
                    <span className="font-medium text-rose-900 dark:text-rose-200">
                      Bu kazanım kaldırılsın mı?
                      {linkedTicketCount > 0 && ` Bağlı ${linkedTicketCount} quiz de silinir.`}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deletingObjId === selectedObj.id}
                        onClick={() => setConfirmDeleteObjId(null)}
                        className="btn-glass btn-sm"
                      >
                        İptal
                      </button>
                      <button
                        type="button"
                        disabled={deletingObjId === selectedObj.id}
                        data-loading={deletingObjId === selectedObj.id ? 'true' : undefined}
                        onClick={() => void handleDeleteObjective(selectedObj.id)}
                        className="btn-tinted btn-sm"
                      >
                        {deletingObjId === selectedObj.id && <BtnSpinner />}
                        <span className="btn-label">Kaldır</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <p>
                      {selectedObj.diagnosticCount} soru · {selectedObj.misconceptionCount} sık yanılgı ·{' '}
                      {selectedObj.transferCount} tekrar sorusu
                    </p>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteObjId(selectedObj.id)}
                      className="font-semibold text-rose-600 transition-colors hover:text-rose-700 hover:underline dark:text-rose-400 dark:hover:text-rose-300"
                    >
                      Kazanımı Kaldır
                    </button>
                  </div>
                )
              ) : (
                !loading && (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Kayıtlı kazanım bulunmuyor. Sağ üstten <strong>Yeni Kazanım</strong> ekleyebilirsiniz.
                  </p>
                )
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="classLabel" className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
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
                  className="ios-input mt-1.5"
                />
              </div>

              <div>
                <label
                  htmlFor="studentCount"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Öğrenci Sayısı
                </label>
                <input
                  id="studentCount"
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={2}
                  value={studentCount}
                  onChange={(e) => setStudentCount(e.target.value.replace(/\D+/g, ''))}
                  placeholder="Örn. 30"
                  className="ios-input mt-1.5"
                />
                <p className="mt-1.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  Öğrenciler yoklama numarasını kâğıda yazar, isim yazmaz.
                </p>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !objectiveId}
              data-loading={submitting ? 'true' : undefined}
              className="btn-primary h-[52px] w-full"
            >
              {submitting && <BtnSpinner />}
              <span className="btn-label">Quizi Hazırla ve Yazdır</span>
              {!submitting && <ChevronRight />}
            </button>
          </form>
        </section>

        {/* SAĞ KART: Quizlerim */}
        <section className="ios-card lg:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">Quizlerim</h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Önceki quizlerine dön veya demo sınıfla dene.
              </p>
            </div>
            {!loading && tickets.length > 0 && !hasDemoTicket && (
              <button
                type="button"
                disabled={openingDemo}
                data-loading={openingDemo ? 'true' : undefined}
                onClick={() => void handleOpenDemo()}
                className="btn-tinted btn-sm"
              >
                {openingDemo && <BtnSpinner />}
                <span className="btn-label">Demo Sınıfı Aç</span>
              </button>
            )}
          </div>

          {loading ? (
            <div className="mt-5 space-y-3">
              <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800/70" />
            </div>
          ) : tickets.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 px-5 py-7 text-center dark:border-white/15 dark:bg-slate-900/60">
              <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-white text-rose-600 shadow-xs dark:border-white/10 dark:bg-slate-800 dark:text-rose-400">
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="8" y="2" width="8" height="4" rx="1" />
                  <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                  <path d="M9 12h6M9 16h4" />
                </svg>
              </div>
              <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">Henüz quizin yok</h3>
              <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Ürünü görmek için hazır demo sınıfı dene: 30 öğrenci ve 180 cevap yüklü gelir.
              </p>
              <button
                type="button"
                disabled={openingDemo}
                data-loading={openingDemo ? 'true' : undefined}
                onClick={() => void handleOpenDemo()}
                className="btn-tinted mt-4"
              >
                {openingDemo && <BtnSpinner />}
                <span className="btn-label">Demo Sınıfı Aç</span>
              </button>
            </div>
          ) : (
            <ul className="mt-5 space-y-3">
              {tickets.map((t) => {
                const isConfirming = confirmDeleteId === t.id;
                const isDeleting = deletingId === t.id;
                const openTarget =
                  t.enteredStudents > 0 ? `#/tickets/${t.id}/dashboard` : `#/tickets/${t.id}/print`;
                return (
                  <li
                    key={t.id}
                    className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 transition-colors hover:border-slate-300 dark:border-white/10 dark:bg-slate-900/70 dark:hover:border-white/20"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                          {t.classLabel}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-300">
                          {t.objectiveTitle}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200">
                        {t.enteredStudents}/{t.studentCount} öğrenci
                      </span>
                    </div>

                    {isConfirming ? (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs dark:border-rose-500/30 dark:bg-rose-950/40">
                        <span className="font-medium text-rose-900 dark:text-rose-200">Bu quiz silinsin mi?</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="btn-glass btn-sm"
                          >
                            İptal
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            data-loading={isDeleting ? 'true' : undefined}
                            onClick={() => void handleDelete(t.id)}
                            className="btn-tinted btn-sm"
                          >
                            {isDeleting && <BtnSpinner />}
                            <span className="btn-label">Sil</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => navigate(openTarget)}
                          className="btn-glass btn-sm"
                        >
                          <span>Aç</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(t.id)}
                          disabled={isDeleting}
                          className="btn-tinted btn-sm"
                        >
                          Sil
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
