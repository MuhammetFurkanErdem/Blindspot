// Gemini Vision API (+ OpenAI Vision yedek) tabanlı Anında Optik & Cevap Kâğıdı Okuyucu.
// - Fotoğrafları asla diske veya veritabanına kaydetmez (sıfır KVKK riski).
// - Karalama, tik (✓), çarpı (✗), daire içine alma ve el yazısı yoklama numarasını okur.
// - Deterministik şema doğrulaması ve net belirsizlik uyarılarıyla Structured JSON döner.
import { OPTION_LABELS, type Confidence, type OptionLabel } from '../shared/types.js';

export interface SheetAnswerRead {
  question: number;
  option: OptionLabel | null;
  confidence: Confidence | null;
  uncertain: boolean;
}

export interface ScanSheetInput {
  imageBase64: string;
  mimeType?: string;
  itemCount: number;
  studentCount?: number;
}

export interface ScanSheetResult {
  source: 'ai' | 'error';
  provider?: 'gemini' | 'openai';
  model?: string;
  sheetDetected: boolean;
  studentNo: number | null;
  studentNoUncertain: boolean;
  answers: SheetAnswerRead[];
  warnings: string[];
  error?: string;
}

export interface ScanSheetOptions {
  geminiApiKey?: string;
  openaiApiKey?: string;
  geminiModel?: string;
  openaiModel?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export type ScanSheetFn = (input: ScanSheetInput, opts?: ScanSheetOptions) => Promise<ScanSheetResult>;

const DEFAULT_GEMINI_CHAIN = [
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
];

function buildGeminiChain(preferred?: string): string[] {
  const first = preferred ?? process.env.GEMINI_MODEL;
  return first ? [...new Set([first, ...DEFAULT_GEMINI_CHAIN])] : DEFAULT_GEMINI_CHAIN;
}

function parseJsonLoose(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  return JSON.parse(cleaned);
}

const VALID_OPTIONS = new Set<string>(OPTION_LABELS);

/** Modelden gelen ham JSON yanıtını katı biçimde doğrular ve normalize eder. */
export function normalizeScanPayload(
  raw: unknown,
  itemCount: number,
  studentCount: number
): Omit<ScanSheetResult, 'source' | 'provider' | 'model' | 'error'> {
  const safeItemCount = Math.max(1, Math.min(12, Math.floor(itemCount)));
  const safeStudentCount = Math.max(1, Math.min(99, Math.floor(studentCount)));
  const warnings: string[] = [];

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      sheetDetected: false,
      studentNo: null,
      studentNoUncertain: true,
      answers: Array.from({ length: safeItemCount }, (_, i) => ({
        question: i + 1,
        option: null,
        confidence: null,
        uncertain: false,
      })),
      warnings: ['Görüntüden geçerli optik form verisi okunamadı.'],
    };
  }

  const obj = raw as Record<string, unknown>;
  const sheetDetected = obj.sheetDetected === false || obj.sheet_detected === false ? false : true;

  // Yoklama numarası (1..studentCount)
  const rawNo = obj.studentNo ?? obj.student_no;
  let studentNo: number | null = null;
  let studentNoUncertain = Boolean(obj.studentNoUncertain ?? obj.student_no_uncertain ?? false);
  if (rawNo !== null && rawNo !== undefined && rawNo !== '') {
    const parsedNo = Number(rawNo);
    if (Number.isInteger(parsedNo) && parsedNo >= 1 && parsedNo <= safeStudentCount) {
      studentNo = parsedNo;
    } else if (Number.isFinite(parsedNo)) {
      studentNoUncertain = true;
      warnings.push(`Okunan yoklama numarası (${parsedNo}) sınıf mevcudu (1–${safeStudentCount}) dışında.`);
    }
  } else if (sheetDetected) {
    studentNoUncertain = true;
    warnings.push('Yoklama numarası net okunamadı; lütfen kontrol edin.');
  }

  // Sorular (1..itemCount)
  const rawAnswers = Array.isArray(obj.answers) ? obj.answers : [];
  const byQuestion = new Map<number, Record<string, unknown>>();
  rawAnswers.forEach((entry, idx) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return;
    const rec = entry as Record<string, unknown>;
    const qNum = Number(rec.question ?? rec.q ?? idx + 1);
    if (Number.isInteger(qNum) && qNum >= 1 && qNum <= safeItemCount && !byQuestion.has(qNum)) {
      byQuestion.set(qNum, rec);
    }
  });

  const answers: SheetAnswerRead[] = [];
  for (let q = 1; q <= safeItemCount; q++) {
    const rec = byQuestion.get(q);
    const rawOpt = typeof rec?.option === 'string' ? rec.option.trim().toUpperCase() : '';
    const option: OptionLabel | null = VALID_OPTIONS.has(rawOpt) ? (rawOpt as OptionLabel) : null;

    const rawConf = rec?.confidence;
    let confidence: Confidence | null = null;
    if (rawConf !== null && rawConf !== undefined && rawConf !== '') {
      const c = Number(rawConf);
      if (c === 1 || c === 2 || c === 3) confidence = c;
    }

    let uncertain = Boolean(rec?.uncertain ?? false);
    if (option && confidence === null) {
      uncertain = true;
    }

    answers.push({ question: q, option, confidence, uncertain });
  }

  // Modelin kendi Türkçe uyarılarını ekle (en fazla 4 kısa uyarı, KVKK için kişisel ad/metin sızdırmadan)
  if (Array.isArray(obj.warnings)) {
    for (const w of obj.warnings) {
      if (typeof w === 'string' && w.trim() && warnings.length < 4) {
        const clean = w.trim().slice(0, 140);
        if (!warnings.includes(clean)) warnings.push(clean);
      }
    }
  }

  if (!sheetDetected && warnings.length === 0) {
    warnings.push('Görüntüde Kör Nokta optik cevap formu algılanamadı.');
  }

  return {
    sheetDetected,
    studentNo,
    studentNoUncertain,
    answers,
    warnings,
  };
}

function buildScanPrompt(itemCount: number, studentCount: number): string {
  return [
    `Sen "Kör Nokta" optik cevap formu ve kısa quiz kâğıdı okuyucususun. Görüntüdeki öğrenci işaretlemelerini çok dikkatli oku ve YALNIZCA geçerli JSON döndür.`,
    `Form düzeni ve kesin okuma kuralları:`,
    `- Sol blok: "YOKLAMA NO (01–60)" — üst satır "Onlar" (0–5), alt satır "Birler" (0–9) baloncukları; veya kâğıdın üst kısmında el yazısıyla yazılmış Yoklama No (1–${studentCount}).`,
    `- Sağ blok: S1..S${itemCount} soruları iki dikey blok hâlindedir: S1–S3 sol blokta, S4–S6 sağ bloktadır; satırları ve sol/sağ blokları kesinlikle birbirine karıştırma.`,
    `- Her soru satırında solda ŞIK (A, B, C, D), ortada dikey çizgi |, sağda ise GÜVEN (1, 2, 3) olmak üzere 2 ayrı grup vardır.`,
    `- GÜVEN grubundaki 3 daireyi (1 en solda, 2 ortada, 3 en sağda) tek tek koyuluk açısından kıyasla ve YALNIZCA içi en koyu doldurulmuş olan tek rakamı seç. Boş/hafif basılı rakamları işaretli sanma.`,
    `- Öğrenci baloncuğu tamamen karalamış, kurşun kalemle taramış, tik (✓), çarpı (✗) veya yuvarlak içine almış olabilir; hepsini işaret say.`,
    `- Eğer görüntüde optik form / cevap kâğıdı yoksa (boş masa, bulanık el hareketi, ilgisiz görüntü) "sheetDetected": false döndür.`,
    `- İki şık veya iki güven düzeyi aynı anda işaretliyse, silikse ya da kararsızsan ilgili soruda "uncertain": true yap ve "warnings" dizisine kısa Türkçe not ekle (ör. "S2 güven puanı belirsiz").`,
    `- Kesinlikle öğrenci adı/kişisel veri yazma; yalnızca yoklama numarası ve şık/güven kodlarını çıkar.`,
    `JSON şeması (tam olarak ${itemCount} soru):`,
    `{"sheetDetected":true,"studentNo":14,"studentNoUncertain":false,"answers":[{"question":1,"option":"A","confidence":3,"uncertain":false}],"warnings":[]}`,
    `Kurallar: option yalnızca "A"|"B"|"C"|"D"|null; confidence yalnızca 1|2|3|null; studentNo 1–${studentCount} arası tam sayı veya null.`,
  ].join('\n');
}

export const scanSheetWithAi: ScanSheetFn = async (input, opts = {}) => {
  const itemCount = Math.max(1, Math.min(12, Math.floor(input.itemCount || 6)));
  const studentCount = Math.max(1, Math.min(99, Math.floor(input.studentCount || 60)));
  const mimeType = input.mimeType || 'image/jpeg';

  const geminiKey = opts.geminiApiKey ?? process.env.GEMINI_API_KEY;
  const openaiKey = opts.openaiApiKey ?? process.env.OPENAI_API_KEY;

  const emptyError = (msg: string): ScanSheetResult => ({
    source: 'error',
    sheetDetected: false,
    studentNo: null,
    studentNoUncertain: true,
    answers: Array.from({ length: itemCount }, (_, i) => ({
      question: i + 1,
      option: null,
      confidence: null,
      uncertain: false,
    })),
    warnings: [msg],
    error: msg,
  });

  if (!geminiKey && !openaiKey) {
    return emptyError('AI tarama için sunucuda GEMINI_API_KEY veya OPENAI_API_KEY tanımlı değil.');
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 25000;
  const prompt = buildScanPrompt(itemCount, studentCount);

  let lastError = 'AI optik tarama servisine ulaşılamadı.';

  // 1. Gemini Vision (hızlı flash-lite zinciri)
  if (geminiKey) {
    const models = buildGeminiChain(opts.geminiModel);
    for (const model of models) {
      try {
        const generationConfig: Record<string, unknown> = {
          responseMimeType: 'application/json',
          temperature: 0,
          ...(model.includes('lite') ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
        };

        const res = await fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    { inlineData: { mimeType, data: input.imageBase64 } },
                    { text: prompt },
                  ],
                },
              ],
              generationConfig,
            }),
            signal: AbortSignal.timeout(timeoutMs),
          }
        );

        if (!res.ok) {
          lastError = `Gemini tarama servisi hata döndü (HTTP ${res.status}).`;
          if (res.status === 503 || res.status === 429 || res.status === 404) {
            continue;
          }
          break;
        }

        const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const rawText = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        let parsed: unknown;
        try {
          parsed = parseJsonLoose(rawText);
        } catch {
          lastError = 'AI tarama yanıtı geçerli JSON biçiminde değildi.';
          continue;
        }

        const normalized = normalizeScanPayload(parsed, itemCount, studentCount);
        return {
          source: 'ai',
          provider: 'gemini',
          model,
          ...normalized,
        };
      } catch (e) {
        const isTimeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
        lastError = isTimeout
          ? `AI tarama servisi ${Math.round(timeoutMs / 1000)} sn zaman aşımına uğradı.`
          : 'AI tarama servisine ulaşılamadı.';
        if (!isTimeout) break;
      }
    }
  }

  // 2. OpenAI Vision (yedek)
  if (openaiKey) {
    const model = opts.openaiModel ?? process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
    try {
      const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model,
          response_format: { type: 'json_object' },
          temperature: 0,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: `data:${mimeType};base64,${input.imageBase64}` } },
                { type: 'text', text: prompt },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        return emptyError(`OpenAI tarama servisi hata döndü (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const rawText = data.choices?.[0]?.message?.content ?? '';
      const parsed = parseJsonLoose(rawText);
      const normalized = normalizeScanPayload(parsed, itemCount, studentCount);
      return {
        source: 'ai',
        provider: 'openai',
        model,
        ...normalized,
      };
    } catch {
      return emptyError('OpenAI tarama servisine ulaşılamadı.');
    }
  }

  return emptyError(lastError);
};
