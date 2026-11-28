import { useState, type ChangeEvent, type FormEvent } from 'react';
import { api } from '../api.js';
import { BtnSpinner, ChevronDown, ChevronLeft, ChevronRight, IosSwitch } from '../components/IosControls.js';
import type {
  DraftMisconception,
  DraftQuestionItem,
  GenerateObjectiveResult,
  ObjectiveDraft,
} from '../../../server/objectiveGenerator.js';

interface Props {
  navigate: (hash: string) => void;
}

const MIS_BADGE: Record<string, string> = {
  M1: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-500/30',
  M2: 'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-500/30',
  M3: 'bg-sky-100 text-sky-900 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-500/30',
  M4: 'bg-violet-100 text-violet-900 border-violet-200 dark:bg-violet-950/60 dark:text-violet-200 dark:border-violet-500/30',
  M5: 'bg-teal-100 text-teal-900 border-teal-200 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-500/30',
};

const RAG_CATEGORY_LABEL: Record<string, string> = {
  maarif_guide: 'Maarif Rehberi',
  misconception_bank: 'Yanılgı Bankası',
  uploaded_doc: 'Yüklenen Belge',
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

const onlyDigits = (v: string) => v.replace(/\D+/g, '');

export function CreateObjectivePage({ navigate }: Props) {
  // Adım 1: Girdi formu
  const [subject, setSubject] = useState('');
  const [grade, setGrade] = useState('');
  const [code, setCode] = useState('');
  const [objectiveText, setObjectiveText] = useState('');
  const [attachment, setAttachment] = useState<{
    name: string;
    mimeType: string;
    sizeBytes: number;
    base64: string;
  } | null>(null);
  const [questionCount, setQuestionCount] = useState('');
  const [retestCount, setRetestCount] = useState('');
  const [maarifMode, setMaarifMode] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [generating, setGenerating] = useState(false);

  // Adım 2: İnceleme & Onay
  const [generated, setGenerated] = useState<GenerateObjectiveResult | null>(null);
  const [draft, setDraft] = useState<ObjectiveDraft | null>(null);
  const [showRagSources, setShowRagSources] = useState(false);
  const [fallbackPending, setFallbackPending] = useState<GenerateObjectiveResult | null>(null);
  const [classLabel, setClassLabel] = useState('8-A');
  const [studentCount, setStudentCount] = useState('30');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const lower = file.name.toLowerCase();
    if (file.size > 18 * 1024 * 1024) {
      setError('Dosya boyutu çok büyük (en fazla 18 MB).');
      e.target.value = '';
      return;
    }
    setExtracting(true);
    try {
      const isImage =
        file.type.startsWith('image/') ||
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp');
      if (lower.endsWith('.pdf') || isImage) {
        const base64 = await fileToBase64(file);
        const mimeType = lower.endsWith('.pdf')
          ? 'application/pdf'
          : file.type || (lower.endsWith('.png') ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
        setAttachment({ name: file.name, mimeType, sizeBytes: file.size, base64 });
      } else if (lower.endsWith('.docx') || lower.endsWith('.txt') || lower.endsWith('.md')) {
        try {
          const contentBase64 = await fileToBase64(file);
          const { text } = await api.extractText({ filename: file.name, contentBase64 });
          setObjectiveText(text);
        } catch (extractErr) {
          if (lower.endsWith('.txt') || lower.endsWith('.md')) {
            const text = await file.text();
            setObjectiveText(text.trim());
          } else {
            throw extractErr;
          }
        }
      } else {
        setError('Yalnızca PDF, DOCX/Word, fotoğraf (PNG/JPG/WEBP) veya TXT dosyaları desteklenir.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dosya okunamadı.');
    } finally {
      setExtracting(false);
      e.target.value = '';
    }
  }

  async function runGenerate(forceRefresh = false) {
    const parsedGrade = Number(grade);
    if (!grade.trim() || !Number.isInteger(parsedGrade) || parsedGrade < 1 || parsedGrade > 12) {
      setError('Lütfen 1 ile 12 arasında geçerli bir sınıf düzeyi girin.');
      return;
    }
    if (!objectiveText.trim() && !attachment) {
      setError('Kazanım metni yazın veya bir kaynak dosyası (PDF, fotoğraf, DOCX) ekleyin.');
      return;
    }
    const parsedQ = questionCount.trim() ? Math.max(1, Math.min(6, Number(questionCount))) : 6;
    const parsedR = retestCount.trim() ? Math.max(1, Math.min(3, Number(retestCount))) : 3;
    setError(null);
    setFallbackPending(null);
    setGenerating(true);
    try {
      const res = await api.generateObjective({
        subject: subject.trim(),
        grade: parsedGrade,
        code: code.trim() || undefined,
        objective_text: objectiveText.trim() || undefined,
        attachment_base64: attachment?.base64,
        attachment_mime_type: attachment?.mimeType,
        attachment_filename: attachment?.name,
        question_count: parsedQ,
        retest_count: parsedR,
        maarif_mode: maarifMode,
        force_refresh: forceRefresh,
      });
      if (res.source === 'fallback') {
        if (draft) {
          setError(res.fallbackReason ?? 'Yapay zekâ ile yeniden üretim başarısız oldu; mevcut taslak korundu.');
        } else {
          // Sessizce alakasız fallback taslağını açma — kullanıcıya nedenini gösterip seçim sun
          setFallbackPending(res);
        }
      } else {
        setGenerated(res);
        setDraft(structuredClone(res.draft));
        setShowRagSources(false);
        setClassLabel(`${res.draft.grade}-A`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Taslak üretilemedi.');
    } finally {
      setGenerating(false);
    }
  }

  function handleGenerate(e: FormEvent) {
    e.preventDefault();
    void runGenerate();
  }

  function acceptFallbackDraft() {
    if (!fallbackPending) return;
    setGenerated(fallbackPending);
    setDraft(structuredClone(fallbackPending.draft));
    setClassLabel(`${fallbackPending.draft.grade}-A`);
    setFallbackPending(null);
  }

  function updateMisconception(idx: number, patch: Partial<DraftMisconception>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const misconceptions = prev.misconceptions.map((m, i) => (i === idx ? { ...m, ...patch } : m));
      return { ...prev, misconceptions };
    });
  }

  function updateQuestion(
    listKey: 'diagnosticItems' | 'transferItems',
    qIdx: number,
    updater: (q: DraftQuestionItem) => DraftQuestionItem
  ) {
    setDraft((prev) => {
      if (!prev) return prev;
      const list = prev[listKey].map((q, i) => (i === qIdx ? updater(q) : q));
      return { ...prev, [listKey]: list };
    });
  }

  async function handleConfirm() {
    if (!draft) return;
    const parsedStudents = studentCount.trim() ? Number(studentCount) : 30;
    if (!Number.isInteger(parsedStudents) || parsedStudents < 1 || parsedStudents > 60) {
      setError('Öğrenci sayısı 1 ile 60 arasında olmalıdır.');
      return;
    }
    setError(null);
    setConfirming(true);
    try {
      const res = await api.confirmObjective({
        draft,
        classLabel: classLabel.trim() || `${draft.grade}-A`,
        studentCount: parsedStudents,
      });
      if (res.ticket) navigate(`#/tickets/${res.ticket.id}/print`);
      else navigate('#/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kazanım kaydedilemedi.');
    } finally {
      setConfirming(false);
    }
  }

  const misCodes = draft?.misconceptions.map((m) => m.code) ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-24">
      {/* Üst başlık */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => (draft ? setDraft(null) : navigate('#/'))}
            className="btn-glass btn-sm mb-2"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>{draft ? 'Kazanım Bilgilerine Dön' : 'Ana Sayfaya Dön'}</span>
          </button>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-950 dark:text-white">
            {draft ? 'Taslağı İncele ve Onayla' : 'Yeni Kazanım & Soru Seti Oluştur'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {draft
              ? 'Kavram yanılgılarını, şıkları ve yanılgı etiketlerini inceleyip düzenleyin; onayladığınızda doğrudan A4 kâğıdı hazırlanır.'
              : 'Kazanım metnini girin veya PDF, fotoğraf, DOCX ya da TXT yükleyin; kavram yanılgısı etiketli soru taslağı üretilsin.'}
          </p>
        </div>

        {/* 2 adımlı gösterge */}
        <div className="inline-flex items-center gap-1 rounded-full border border-black/5 bg-slate-100 p-1 text-xs dark:border-white/10 dark:bg-slate-800/80">
          <span
            className={`rounded-full px-3 py-1 font-medium ${
              !draft ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            1. Kazanım Girişi
          </span>
          <span
            className={`rounded-full px-3 py-1 font-medium ${
              draft ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            2. İncele ve Onayla
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Kontrollü AI Hata / Fallback Seçim Kartı */}
      {!draft && fallbackPending && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-5 text-sm shadow-xs dark:border-amber-500/40 dark:bg-amber-950/40">
          <div className="font-semibold text-amber-950 dark:text-amber-100">
            Yapay zekâ taslağı oluşturulamadı
          </div>
          <p className="mt-1 text-xs text-amber-900 dark:text-amber-200">
            {fallbackPending.fallbackReason ?? 'AI servisinden geçerli yanıt alınamadı.'}
          </p>
          {fallbackPending.error_detail && fallbackPending.error_detail !== fallbackPending.fallbackReason && (
            <pre className="mt-2 overflow-x-auto rounded-lg border border-amber-300/60 bg-white/70 p-2.5 font-mono text-[11px] text-amber-950 dark:border-amber-500/20 dark:bg-slate-950/60 dark:text-amber-200">
              {fallbackPending.error_detail}
            </pre>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={generating}
              data-loading={generating ? 'true' : undefined}
              onClick={() => void runGenerate()}
              className="btn-primary h-10 px-4 text-xs"
            >
              {generating && <BtnSpinner />}
              <span className="btn-label">Tekrar Dene</span>
            </button>
            <button
              type="button"
              onClick={acceptFallbackDraft}
              className="btn-glass btn-sm"
            >
              Hazır Örnek Taslakla Devam Et ({fallbackPending.draft.title})
            </button>
          </div>
        </div>
      )}

      {/* ADIM 1: KAZANIM GİRİŞİ */}
      {!draft && (
        <section className="ios-card">
          <form onSubmit={handleGenerate} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="subject" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Ders
                </label>
                <input
                  id="subject"
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Örn. Fen Bilimleri"
                  className="ios-input mt-1.5"
                />
              </div>

              <div>
                <label htmlFor="grade" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Sınıf
                </label>
                <input
                  id="grade"
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={2}
                  value={grade}
                  onChange={(e) => setGrade(onlyDigits(e.target.value))}
                  placeholder="Örn. 8"
                  className="ios-input mt-1.5"
                />
              </div>

              <div>
                <label htmlFor="code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  MEB Kazanım Kodu (Opsiyonel)
                </label>
                <input
                  id="code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Örn. F.8.3.1"
                  className="ios-input mt-1.5"
                />
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="objectiveText" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {attachment ? 'Ek Not / Odak (Opsiyonel)' : 'Kazanım Metni'}
                </label>
                <label className="btn-glass btn-sm">
                  {extracting ? 'Ekleniyor...' : 'PDF / Fotoğraf / DOCX / TXT Ekle'}
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.md,image/png,image/jpeg,image/webp"
                    disabled={extracting}
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Ekli ham PDF veya Fotoğraf kartı */}
              {attachment && (
                <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-emerald-300/80 bg-emerald-50/70 px-3.5 py-2.5 text-xs dark:border-emerald-500/30 dark:bg-emerald-950/30">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-emerald-950 dark:text-emerald-100">
                      {attachment.mimeType.startsWith('image/') ? 'Fotoğraf Eklendi' : 'PDF Eklendi'}: {attachment.name}
                    </div>
                    <div className="text-[11px] text-emerald-800/80 dark:text-emerald-200/80">
                      {(attachment.sizeBytes / 1024 / 1024).toFixed(2)} MB · Doğrudan multimodal olarak analiz edilecek
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    className="shrink-0 rounded-md border border-emerald-700/20 px-2 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-400/20 dark:text-emerald-200 dark:hover:bg-emerald-900/40"
                  >
                    Kaldır
                  </button>
                </div>
              )}

              <textarea
                id="objectiveText"
                required={!attachment}
                rows={attachment ? 2 : 4}
                value={objectiveText}
                onChange={(e) => setObjectiveText(e.target.value)}
                placeholder={
                  attachment
                    ? 'İsteğe bağlı not yazın (ör. yalnızca 2. sayfadaki kazanımları kullan)...'
                    : 'Kazanım metnini buraya yazın veya yukarıdan PDF, fotoğraf, DOCX veya TXT dosyası ekleyin...'
                }
                className="mt-2 w-full rounded-xl border border-black/10 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-slate-900 focus:outline-none dark:border-white/15 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-4 sm:max-w-sm">
              <div>
                <label htmlFor="qCount" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Ana Soru Sayısı
                </label>
                <input
                  id="qCount"
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={questionCount}
                  onChange={(e) => setQuestionCount(onlyDigits(e.target.value))}
                  placeholder="6 (varsayılan)"
                  className="ios-input mt-1.5"
                />
              </div>
              <div>
                <label htmlFor="rCount" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Transfer Tekrar Sayısı
                </label>
                <input
                  id="rCount"
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={retestCount}
                  onChange={(e) => setRetestCount(onlyDigits(e.target.value))}
                  placeholder="3 (varsayılan)"
                  className="ios-input mt-1.5"
                />
              </div>
            </div>

            <div className="rounded-2xl border border-black/8 bg-slate-50/80 px-4 py-3 dark:border-white/10 dark:bg-slate-900/60">
              <IosSwitch
                label="Türkiye Yüzyılı Maarif Modeli Modu"
                checked={maarifMode}
                onChange={setMaarifMode}
                className="w-full px-0 py-0"
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Soruları gerçek hayat bağlamı, alan becerisi ve kavramsal muhakeme odaklı üretir.
              </p>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={generating || (!objectiveText.trim() && !attachment)}
                data-loading={generating ? 'true' : undefined}
                className="btn-primary w-full sm:w-auto"
              >
                {generating && <BtnSpinner />}
                <span className="btn-label">
                  {generating ? 'Kavram yanılgıları ve sorular üretiliyor...' : 'Soru ve Yanılgı Taslağı Oluştur'}
                </span>
                {!generating && <ChevronRight />}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ADIM 2: TASLAĞI İNCELE VE ONAYLA */}
      {draft && generated && (
        <div className="space-y-6">
          {/* Kaynak ve başlık özeti */}
          <section className="rounded-2xl border border-black/5 bg-white/80 p-5 shadow-xs backdrop-blur-md dark:border-white/10 dark:bg-slate-900/75">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {generated.source === 'cache' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/80 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-200">
                    Önbellekten anında yüklendi
                  </span>
                ) : (
                  <span className="rounded-full border border-black/10 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200">
                    {generated.source === 'ai'
                      ? `AI Taslağı (${generated.provider ?? 'LLM'})`
                      : 'Doğrulanmış Hazır Taslak (Fallback)'}
                  </span>
                )}
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {draft.grade}. Sınıf {draft.subject} · {draft.code}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {generated.source === 'cache' && (
                  <button
                    type="button"
                    disabled={generating}
                    data-loading={generating ? 'true' : undefined}
                    onClick={() => void runGenerate(true)}
                    className="btn-glass btn-sm"
                  >
                    {generating && <BtnSpinner />}
                    <span className="btn-label">{generating ? 'Yeniden üretiliyor...' : 'Yeniden Üret'}</span>
                  </button>
                )}
                {generated.fallbackReason && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{generated.fallbackReason}</span>
                )}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">Kazanım Başlığı</label>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 dark:border-white/15 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">Kazanım Açıklaması</label>
                <input
                  type="text"
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm text-slate-700 dark:border-white/15 dark:bg-slate-900 dark:text-slate-200"
                />
              </div>
            </div>
          </section>

          {/* Kullanılan Bilgi Kaynakları (RAG) — sade açılır-kapanır şerit */}
          {generated.rag_sources && generated.rag_sources.length > 0 && (
            <section className="rounded-2xl border border-black/5 bg-white/75 shadow-xs backdrop-blur-md dark:border-white/10 dark:bg-slate-900/70">
              <button
                type="button"
                aria-expanded={showRagSources}
                onClick={() => setShowRagSources((prev) => !prev)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
              >
                <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
                  </svg>
                  <span className="truncate">Kullanılan Bilgi Kaynakları (RAG)</span>
                  <span className="shrink-0 rounded-full border border-black/10 bg-slate-100/90 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-300">
                    {generated.rag_sources.length} kaynak
                  </span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 dark:text-slate-400 ${
                    showRagSources ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showRagSources && (
                <div className="divide-y divide-black/5 border-t border-black/5 px-4 py-1 dark:divide-white/10 dark:border-white/10">
                  {generated.rag_sources.map((src, idx) => (
                    <div key={`${src.source_name}-${idx}`} className="py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white">
                            {src.source_name}
                          </span>
                          <span className="rounded-full border border-black/8 bg-slate-100/80 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:border-white/10 dark:bg-slate-800/90 dark:text-slate-300">
                            {RAG_CATEGORY_LABEL[src.category] ?? src.category}
                          </span>
                        </div>
                        {src.score > 0 && (
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            Eşleşme %{Math.min(100, Math.round(src.score * 100))}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        “{src.snippet}”
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Bölüm 1: Kavram Yanılgıları (yalnızca ad ve açıklama — 5 dk müdahale kartları Karar Panelinde görünür) */}
          <section className="space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              1. Tespit Edilen Kavram Yanılgıları
            </h2>
            <div className="space-y-3">
              {draft.misconceptions.map((m, idx) => (
                <div
                  key={m.code}
                  className="rounded-2xl border border-black/5 bg-white p-4 shadow-xs sm:p-5 dark:border-white/10 dark:bg-[#111827]"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`shrink-0 rounded-md border px-2.5 py-1 font-mono text-xs font-bold ${MIS_BADGE[m.code] ?? MIS_BADGE.M1}`}
                    >
                      {m.code}
                    </span>
                    <input
                      type="text"
                      value={m.label}
                      onChange={(e) => updateMisconception(idx, { label: e.target.value })}
                      className="min-w-0 flex-1 rounded-lg border border-black/10 bg-transparent px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-slate-900 focus:outline-none dark:border-white/10 dark:text-white"
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className="inline-flex shrink-0 items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-950/50 dark:text-indigo-200">
                      Alan Becerisi
                    </span>
                    <input
                      type="text"
                      aria-label={`${m.code} alan becerisi`}
                      value={m.skillTag ?? ''}
                      onChange={(e) => updateMisconception(idx, { skillTag: e.target.value || null })}
                      placeholder="Örn. Matematiksel Muhakeme, Modelleme"
                      className="min-w-[180px] flex-1 rounded-lg border border-black/10 bg-transparent px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none dark:border-white/10 dark:text-slate-200"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={m.description}
                    onChange={(e) => updateMisconception(idx, { description: e.target.value })}
                    className="mt-2.5 w-full rounded-lg border border-black/10 bg-slate-50/70 px-3 py-2 text-sm leading-relaxed text-slate-700 focus:border-slate-900 focus:outline-none dark:border-white/10 dark:bg-slate-900/70 dark:text-slate-300"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Bölüm 2: Ana Tanılama Soruları ve Transfer Soruları */}
          {([
            ['diagnosticItems', '2. Ana Tanılama Soruları'],
            ['transferItems', '3. Transfer / Tekrar Soruları'],
          ] as const).map(([listKey, heading]) => (
            <section key={listKey} className="space-y-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{heading}</h2>
              <div className="space-y-3">
                {draft[listKey].map((q, qIdx) => (
                  <div
                    key={`${listKey}-${qIdx}`}
                    className="rounded-2xl border border-black/5 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#111827]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        {listKey === 'diagnosticItems' ? `Soru ${qIdx + 1}` : `Transfer ${qIdx + 1}`} · {q.topicTag}
                      </span>
                      {listKey === 'transferItems' && (
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                          <span>Hedef Yanılgı:</span>
                          <select
                            value={q.targetMisconceptionCode ?? misCodes[0] ?? 'M1'}
                            onChange={(e) =>
                              updateQuestion(listKey, qIdx, (cur) => ({
                                ...cur,
                                targetMisconceptionCode: e.target.value,
                              }))
                            }
                            className="rounded-md border border-black/10 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-slate-800 dark:text-white"
                          >
                            {misCodes.map((mc) => (
                              <option key={mc} value={mc}>
                                {mc}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>

                    <textarea
                      rows={2}
                      value={q.stem}
                      onChange={(e) => updateQuestion(listKey, qIdx, (cur) => ({ ...cur, stem: e.target.value }))}
                      className="mt-2 w-full rounded-lg border border-black/10 bg-slate-50/70 px-3 py-2 text-sm font-medium text-slate-900 focus:border-slate-900 focus:outline-none dark:border-white/10 dark:bg-slate-900/70 dark:text-white"
                    />

                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {q.options.map((opt, oIdx) => (
                        <div
                          key={opt.label}
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 ${
                            opt.isCorrect
                              ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-500/40 dark:bg-emerald-950/30'
                              : 'border-black/8 bg-white dark:border-white/10 dark:bg-slate-900/50'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`${listKey}-${qIdx}-correct`}
                            checked={opt.isCorrect}
                            title="Doğru cevap olarak işaretle"
                            onChange={() =>
                              updateQuestion(listKey, qIdx, (cur) => ({
                                ...cur,
                                options: cur.options.map((o, i) =>
                                  i === oIdx
                                    ? { ...o, isCorrect: true, misconceptionCode: null }
                                    : {
                                        ...o,
                                        isCorrect: false,
                                        misconceptionCode: o.misconceptionCode ?? misCodes[0] ?? 'M1',
                                      }
                                ),
                              }))
                            }
                            className="shrink-0 accent-emerald-600"
                          />
                          <span className="shrink-0 font-mono text-xs font-bold text-slate-700 dark:text-slate-300">
                            {opt.label})
                          </span>
                          <input
                            type="text"
                            value={opt.text}
                            onChange={(e) =>
                              updateQuestion(listKey, qIdx, (cur) => ({
                                ...cur,
                                options: cur.options.map((o, i) => (i === oIdx ? { ...o, text: e.target.value } : o)),
                              }))
                            }
                            className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 focus:outline-none dark:text-slate-200"
                          />
                          {opt.isCorrect ? (
                            <span className="shrink-0 rounded-md bg-emerald-700 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              Doğru
                            </span>
                          ) : (
                            <select
                              aria-label={`${opt.label} şıkkı yanılgı kodu`}
                              value={opt.misconceptionCode ?? misCodes[0] ?? 'M1'}
                              onChange={(e) =>
                                updateQuestion(listKey, qIdx, (cur) => ({
                                  ...cur,
                                  options: cur.options.map((o, i) =>
                                    i === oIdx ? { ...o, misconceptionCode: e.target.value } : o
                                  ),
                                }))
                              }
                              className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                                MIS_BADGE[opt.misconceptionCode ?? 'M1'] ?? MIS_BADGE.M1
                              }`}
                            >
                              {misCodes.map((mc) => (
                                <option key={mc} value={mc} className="bg-white text-slate-900">
                                  {mc}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}

          {/* Sabit alt onay çubuğu (buğulu cam) */}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/10 bg-white/85 backdrop-blur-xl dark:border-white/10 dark:bg-[#0B0F17]/85">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Bu taslak öğretmen onayı olmadan kaydedilmez.
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="Sınıf / Şube"
                  value={classLabel}
                  onChange={(e) => setClassLabel(e.target.value)}
                  placeholder="Şube (8-A)"
                  className="w-24 rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-slate-800 dark:text-white"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Öğrenci Sayısı"
                  maxLength={2}
                  value={studentCount}
                  onChange={(e) => setStudentCount(onlyDigits(e.target.value))}
                  placeholder="30"
                  className="w-20 rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  disabled={confirming}
                  data-loading={confirming ? 'true' : undefined}
                  onClick={handleConfirm}
                  className="btn-primary h-11 px-5 text-sm"
                >
                  {confirming && <BtnSpinner />}
                  <span className="btn-label">Onayla ve Quiz Oluştur</span>
                  {!confirming && <ChevronRight />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
