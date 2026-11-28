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
    Promise.all([api.listObjectives(), api.listTickets()])
      .then(([objs, tks]) => {
        setObjectives(objs);
        setTickets(tks);
        if (objs.length > 0) setObjectiveId(objs[0].id);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Veriler yüklenemedi.'))
      .finally(() => setLoading(false));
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
    <div className="mx-auto max-w-5xl space-y-8">
      {/* Kahraman başlık */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              Kâğıt Öncelikli · Sıfır KVKK Riski
            </span>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Sınıfındaki <span className="text-rose-600">yüksek güvenli yanlışları</span> 5 dakikada gör
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Öğrenci cihazı veya hesabı yok. A4 çıkış biletini yazdır, sınıfta uygula, klavyeyle 2 dakikada gir;
              ertesi ders için tek bir öncelikli karar ve 5 dakikalık somut etkinlik hazır olsun.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <div className="font-semibold text-slate-800">4 Adımda Akış</div>
            <ol className="mt-1.5 space-y-1">
              <li>1. Kazanım seç ve A4 kâğıdı yazdır</li>
              <li>2. Klavye kısayoluyla (A3, B1) gir</li>
              <li>3. Öncelikli Karar Kartı + Isı Haritası</li>
              <li>4. 2 gün sonrası için 3 soruluk tekrar</li>
            </ol>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Yeni bilet formu */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-3">
          <h2 className="text-lg font-bold text-slate-900">Yeni Tanılama Bileti Oluştur</h2>
          <p className="mt-1 text-xs text-slate-500">
            Kazanımı ve sınıf mevcudunu seçin; yazdırılabilir A4 değerlendirme kâğıdı anında hazırlanır.
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="objective" className="block text-sm font-medium text-slate-700">
                Kazanım
              </label>
              <select
                id="objective"
                value={objectiveId}
                onChange={(e) => setObjectiveId(e.target.value)}
                disabled={loading || objectives.length === 0}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              >
                {objectives.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.grade}. Sınıf {o.subject} · {o.code} — {o.title}
                  </option>
                ))}
              </select>
              {selectedObj && (
                <p className="mt-1.5 text-xs text-slate-500">
                  {selectedObj.diagnosticCount} ana tanılama sorusu · {selectedObj.misconceptionCount} kavram yanılgısı
                  · {selectedObj.transferCount} transfer tekrar sorusu
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="classLabel" className="block text-sm font-medium text-slate-700">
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
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <div>
                <label htmlFor="studentCount" className="block text-sm font-medium text-slate-700">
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
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !objectiveId}
              className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting ? 'Oluşturuluyor...' : 'Bilet Oluştur ve A4 Kâğıdı Hazırla →'}
            </button>
          </form>
        </section>

        {/* Mevcut biletler */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
          <h2 className="text-lg font-bold text-slate-900">Mevcut Biletler</h2>
          <p className="mt-1 text-xs text-slate-500">Demo sınıfını inceleyebilir veya önceki biletlere dönebilirsiniz.</p>

          {loading ? (
            <p className="mt-4 text-sm text-slate-500">Yükleniyor...</p>
          ) : tickets.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">Henüz bilet yok.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {tickets.map((t) => (
                <li key={t.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{t.classLabel}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200">
                      {t.enteredStudents}/{t.studentCount} öğrenci
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-600">{t.objectiveTitle}</p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => navigate(`#/tickets/${t.id}/print`)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      A4 Kâğıt
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`#/tickets/${t.id}/enter`)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Veri Girişi
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`#/tickets/${t.id}/dashboard`)}
                      className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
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
