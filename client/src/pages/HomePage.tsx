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
      setError(err instanceof Error ? err.message : 'Bilet oluşturulamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  const selectedObj = objectives.find((o) => o.id === objectiveId);

  return (
    <div className="mx-auto max-w-5xl space-y-6 sm:space-y-8">
      {/* Editöryal üst özet */}
      <section className="rounded-2xl border border-black/5 bg-white p-6 shadow-xs sm:p-8 dark:border-white/10 dark:bg-[#111827]">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-start">
          <div className="max-w-2xl">
            <span className="inline-flex items-center rounded-full border border-black/8 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700 dark:border-white/10 dark:bg-slate-800/80 dark:text-slate-300">
              Kâğıt Öncelikli · Sıfır KVKK Riski · Deterministik Analiz
            </span>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
              Sınıfındaki <span className="text-rose-600 dark:text-rose-400">yüksek güvenli yanlışları</span> 5 dakikada gör
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Öğrenci cihazı veya hesabı yok. Optik formlu A4 çıkış biletini yazdır, sınıfta uygula, OMR tarayıcı veya
              klavyeyle 2 dakikada gir; ertesi ders için tek bir öncelikli karar ve 5 dakikalık somut etkinlik hazır olsun.
            </p>
          </div>

          <div className="shrink-0 rounded-xl border border-black/5 bg-slate-50/80 px-4 py-3.5 text-xs text-slate-600 dark:border-white/10 dark:bg-slate-900/70 dark:text-slate-400">
            <div className="font-semibold text-slate-900 dark:text-white">4 Adımda Akış</div>
            <ol className="mt-2 space-y-1.5">
              <li>1. Kazanım seç ve A4 + optik kâğıdı yazdır</li>
              <li>2. Optik tara (OMR) veya klavyeyle (A3, B1) gir</li>
              <li>3. Öncelikli Karar Kartı ve Isı Haritası</li>
              <li>4. 2 gün sonrası için 3 soruluk tekrar</li>
            </ol>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Yeni bilet formu */}
        <section className="rounded-2xl border border-black/5 bg-white p-6 shadow-xs lg:col-span-3 dark:border-white/10 dark:bg-[#111827]">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Yeni Tanılama Bileti Oluştur</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Kazanımı ve sınıf mevcudunu seçin; yazdırılabilir A4 değerlendirme ve optik kâğıdı anında hazırlanır.
          </p>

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
              {submitting ? 'Oluşturuluyor...' : 'Bilet Oluştur ve A4 Kâğıdı Hazırla →'}
            </button>
          </form>
        </section>

        {/* Mevcut biletler */}
        <section className="rounded-2xl border border-black/5 bg-white p-6 shadow-xs lg:col-span-2 dark:border-white/10 dark:bg-[#111827]">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Mevcut Biletler</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Demo sınıfını inceleyebilir veya önceki biletlere dönebilirsiniz.
          </p>

          {loading ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Yükleniyor...</p>
          ) : tickets.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Henüz bilet yok.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {tickets.map((t) => (
                <li
                  key={t.id}
                  className="rounded-xl border border-black/5 bg-slate-50/80 p-3.5 dark:border-white/10 dark:bg-slate-900/70"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{t.classLabel}</span>
                    <span className="rounded-full border border-black/5 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-300">
                      {t.enteredStudents}/{t.studentCount} öğrenci
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{t.objectiveTitle}</p>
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
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
