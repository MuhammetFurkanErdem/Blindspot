import { useEffect, useState, type FormEvent } from 'react';
import { api, type ObjectiveSummary, type TicketListItem } from '../api.js';

interface Props {
  navigate: (hash: string) => void;
}

const FLOW_STEPS = [
  {
    num: 1,
    title: 'Quizi yazdır',
    desc: '6 soruluk A4 ve optik kâğıt hazır.',
  },
  {
    num: 2,
    title: 'Cevapları gir',
    desc: 'Fotoğraf veya klavyeyle hızlı aktar.',
  },
  {
    num: 3,
    title: 'Önce neyi anlatacağını gör',
    desc: 'En kritik yanılgı ve 5 dk etkinlik.',
  },
  {
    num: 4,
    title: '2 gün sonra tekrar kâğıdı',
    desc: 'Farklı örneklerle 3 soruluk kontrol.',
  },
];

const DEMO_CLASS_LABEL = '6-A (Demo Sınıfı)';

export function HomePage({ navigate }: Props) {
  const [objectives, setObjectives] = useState<ObjectiveSummary[]>([]);
  const [tickets, setTickets] = useState<TicketListItem[]>([]);
  const [objectiveId, setObjectiveId] = useState('');
  const [classLabel, setClassLabel] = useState('6-B');
  const [studentCount, setStudentCount] = useState(30);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [openingDemo, setOpeningDemo] = useState(false);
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

  const selectedObj = objectives.find((o) => o.id === objectiveId);
  const hasDemoTicket = tickets.some(
    (t) => t.classLabel === DEMO_CLASS_LABEL || t.classLabel.toLocaleLowerCase('tr-TR').includes('demo')
  );

  return (
    <div className="space-y-6">
      {/* ÜST HERO KARTI */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-7 dark:border-white/10 dark:bg-[#111827]">
        <h1 className="max-w-3xl text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
          Öğrencilerin{' '}
          <span className="text-rose-600 dark:text-rose-400">&ldquo;eminim&rdquo;</span> deyip{' '}
          <span className="text-rose-600 dark:text-rose-400">yanlış</span> yaptığı konuları bul.
        </h1>
        <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-[15px] dark:text-slate-300">
          6 soruluk kâğıt quiz yap, cevapları gir. Ertesi dersin ilk 5 dakikasında neyi düzelteceğin hazır olsun.
        </p>

        {/* 3 güven rozeti */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {[
            {
              label: 'Sadece kâğıt ve kalem',
              icon: (
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8" />
              ),
            },
            {
              label: 'Öğrenci adı tutulmaz',
              icon: (
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z M9 12l2 2 4-4" />
              ),
            },
            {
              label: '5 dakikada karar',
              icon: (
                <>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </>
              ),
            },
          ].map((badge) => (
            <span
              key={badge.label}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-slate-800/80 dark:text-slate-200"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {badge.icon}
              </svg>
              {badge.label}
            </span>
          ))}
        </div>
      </section>

      {/* 4 ADIMLI YATAY AKIŞ ŞERİDİ (mobilde dikey) */}
      <section aria-label="Nasıl çalışır" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {FLOW_STEPS.map((step) => (
          <div
            key={step.num}
            className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-xs dark:border-white/10 dark:bg-[#111827]"
          >
            <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-50 text-xs font-bold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-500/30">
              {step.num}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white">{step.title}</div>
              <p className="mt-0.5 text-xs leading-snug text-slate-600 dark:text-slate-300">{step.desc}</p>
            </div>
          </div>
        ))}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {/* ANA İKİ KART */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* SOL KART: Yeni Kısa Quiz Hazırla */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs lg:col-span-7 dark:border-white/10 dark:bg-[#111827]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
                Yeni Kısa Quiz Hazırla
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Konuyu ve öğrenci sayısını seç; yazdırılabilir quiz ve cevap kâğıdı hemen hazırlanır.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('#/objectives/new')}
              className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 dark:border-white/15 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              + Kendi Konunu Ekle (yapay zekâ ile)
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label htmlFor="objective" className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Konu / Kazanım
              </label>
              <select
                id="objective"
                value={objectiveId}
                onChange={(e) => setObjectiveId(e.target.value)}
                disabled={loading || objectives.length === 0}
                className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 transition focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/25 disabled:opacity-50 dark:border-white/15 dark:bg-slate-900 dark:text-white dark:focus:border-rose-400"
              >
                {objectives.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.grade}. Sınıf {o.subject} · {o.code} — {o.title}
                  </option>
                ))}
              </select>
              {selectedObj && (
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {selectedObj.diagnosticCount} soru · {selectedObj.misconceptionCount} sık yanılgı ·{' '}
                  {selectedObj.transferCount} tekrar sorusu
                </p>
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
                  className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 transition focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/25 dark:border-white/15 dark:bg-slate-900 dark:text-white dark:focus:border-rose-400"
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
                  type="number"
                  required
                  min={1}
                  max={60}
                  value={studentCount}
                  onChange={(e) => setStudentCount(Number(e.target.value))}
                  className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 transition focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/25 dark:border-white/15 dark:bg-slate-900 dark:text-white dark:focus:border-rose-400"
                />
                <p className="mt-1.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  Öğrenciler yoklama numarasını kâğıda yazar, isim yazmaz.
                </p>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !objectiveId}
              className="h-11 w-full rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-rose-600 dark:hover:bg-rose-500 dark:focus-visible:ring-offset-[#111827]"
            >
              {submitting ? 'Hazırlanıyor...' : 'Quizi Hazırla ve Yazdır →'}
            </button>
          </form>
        </section>

        {/* SAĞ KART: Quizlerim */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs lg:col-span-5 dark:border-white/10 dark:bg-[#111827]">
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
                onClick={() => void handleOpenDemo()}
                className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {openingDemo ? 'Açılıyor...' : 'Demo Sınıfı Aç'}
              </button>
            )}
          </div>

          {loading ? (
            <div className="mt-5 space-y-3">
              <div className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70" />
            </div>
          ) : tickets.length === 0 ? (
            /* Tasarımlı Boş Durum */
            <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-5 py-7 text-center dark:border-white/15 dark:bg-slate-900/60">
              <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-rose-600 shadow-xs dark:border-white/10 dark:bg-slate-800 dark:text-rose-400">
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
                onClick={() => void handleOpenDemo()}
                className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 shadow-xs transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 disabled:opacity-50 dark:border-white/15 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
              >
                {openingDemo && (
                  <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                )}
                {openingDemo ? 'Demo sınıfı hazırlanıyor...' : 'Demo Sınıfı Aç'}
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
                    className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 transition-colors hover:border-slate-300 dark:border-white/10 dark:bg-slate-900/70 dark:hover:border-white/20"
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
                      <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs dark:border-rose-500/30 dark:bg-rose-950/40">
                        <span className="font-medium text-rose-900 dark:text-rose-200">Bu quiz silinsin mi?</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-slate-800 dark:text-slate-200"
                          >
                            İptal
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDelete(t.id)}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            {isDeleting ? 'Siliniyor...' : 'Sil'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => navigate(openTarget)}
                          className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-900 transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 dark:border-white/15 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
                        >
                          Aç →
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(t.id)}
                          disabled={isDeleting}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 dark:text-slate-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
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
