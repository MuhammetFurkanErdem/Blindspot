// Opsiyonel AI yardımcı katmanı.
// - Yalnızca öğretmen ONAYINA sunulan TASLAK üretir; analiz/puanlama asla AI'ya bağlı değildir.
// - GEMINI_API_KEY yoksa ya da çağrı başarısız olursa deterministik şablon (fallback) döner; asla çökmez.
import type { MisconceptionStat } from '../shared/analysis.js';
import type { Misconception, Objective } from '../shared/types.js';

export type SuggestKind = 'activity' | 'question';

export interface SuggestInput {
  kind: SuggestKind;
  objective: Objective;
  misconception: Misconception;
  stat?: MisconceptionStat;
}

export interface DraftOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

export interface Draft {
  title: string;
  minutes?: number;
  steps?: string[];
  stem?: string;
  options?: DraftOption[];
}

export interface SuggestResult {
  source: 'ai' | 'fallback';
  kind: SuggestKind;
  misconceptionId: string;
  status: 'taslak';
  notice: string;
  draft: Draft;
  fallbackReason?: string;
}

export interface SuggestOptions {
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export type SuggestFn = (input: SuggestInput, opts?: SuggestOptions) => Promise<SuggestResult>;

const NOTICE = 'Bu bir taslaktır. Sınıfta kullanmadan önce öğretmen tarafından kontrol edilip onaylanmalıdır.';

// ——— Deterministik fallback içerikleri ———
const FALLBACK_ACTIVITIES: Record<string, Draft> = {
  M1: {
    title: 'Kesir Kulesi Yarışı',
    minutes: 5,
    steps: [
      '(1 dk) Tahtaya 1/2, 1/3, 1/4, 1/6, 1/8 kartlarını karışık asın.',
      '(2 dk) Gruplar, kesir şeritlerini üst üste koyarak kartları büyükten küçüğe dizer.',
      '(1 dk) "Payda büyüdükçe parça ne oluyor?" sorusuna her grup tek cümlelik kural yazar.',
      '(1 dk) Yanlış dizen grup, doğru dizen gruba nedenini açıklatır.',
    ],
  },
  M2: {
    title: 'Hatalı Çözümü Yakala',
    minutes: 5,
    steps: [
      '(1 dk) Tahtaya "Deniz: 1/4 + 1/4 = 2/8" yazın. "Deniz haklı mı?" diye oylama yapın.',
      '(2 dk) Bir kâğıt şeridin 1/4\'ünü iki kez boyatın; sonucun 2/4 = 1/2 olduğunu görsünler.',
      '(1 dk) "2/8, 1/4\'e eşit; iki çeyrek bir çeyrek olabilir mi?" sorusuyla çelişkiyi vurgulayın.',
      '(1 dk) Eşler 1/3 + 1/6 işlemini önce tahmin, sonra hesapla çözer.',
    ],
  },
  M3: {
    title: 'Eş mi, Değil mi? Kartları',
    minutes: 5,
    steps: [
      '(1 dk) 6 şekil kartı gösterin: üçü eş, üçü eş olmayan parçalara bölünmüş.',
      '(2 dk) Öğrenciler kartları "kesir yazılabilir / önce eşlemek gerekir" diye iki gruba ayırır.',
      '(1 dk) Eş olmayan bir kartı birlikte eş parçalara tamamlayın ve kesri yazın.',
      '(1 dk) Çıkış: "Kesir yazmadan önce sorulacak soru nedir?" — tek cümle.',
    ],
  },
  M4: {
    title: 'Bütüne Ne Kadar Kaldı?',
    minutes: 5,
    steps: [
      '(1 dk) 3/4, 4/5, 5/6 kesirlerini şeritlerle gösterin; her birinde boş kalan parçayı işaretletin.',
      '(2 dk) "Boş kalan parça hangisinde en küçük?" sorusuyla kesirleri sıralatın.',
      '(1 dk) "Pay ile payda arasındaki fark aynı olsa da kesirler eşit değildir" cümlesini yazdırın.',
      '(1 dk) Sayı doğrusunda 3 kesrin yerini işaretleyerek kontrol edin.',
    ],
  },
};

const FALLBACK_QUESTIONS: Record<string, Draft> = {
  M1: {
    title: 'Ek soru — birim kesir karşılaştırma',
    stem: 'Aynı uzunluktaki iki ipten biri 3, diğeri 7 eş parçaya kesildi. Hangi ipin BİR parçası daha uzundur?',
    options: [
      { label: 'A', text: '7 parçaya kesilen ipin', isCorrect: false },
      { label: 'B', text: '3 parçaya kesilen ipin', isCorrect: true },
      { label: 'C', text: 'Parçalar eşit uzunluktadır', isCorrect: false },
      { label: 'D', text: 'İplerin uzunluğu bilinmeden söylenemez', isCorrect: false },
    ],
  },
  M2: {
    title: 'Ek soru — eş paydalı toplama',
    stem: 'Bir bidonun 2/6\'sı sabah, 3/6\'sı akşam dolduruldu. Bidonun ne kadarı doldu?',
    options: [
      { label: 'A', text: '5/12', isCorrect: false },
      { label: 'B', text: '5/6', isCorrect: true },
      { label: 'C', text: '6/36', isCorrect: false },
      { label: 'D', text: '5/36', isCorrect: false },
    ],
  },
  M3: {
    title: 'Ek soru — eş parça',
    stem: 'Bir tahta 1 büyük ve 2 küçük parçaya ayrılmıştır. Büyük parça tahtanın yarısıdır ve iki küçük parça birbirine eştir. Bir küçük parça tahtanın ne kadarıdır?',
    options: [
      { label: 'A', text: '1/3', isCorrect: false },
      { label: 'B', text: '1/4', isCorrect: true },
      { label: 'C', text: '1/2', isCorrect: false },
      { label: 'D', text: 'Söylenemez', isCorrect: false },
    ],
  },
  M4: {
    title: 'Ek soru — kesri tek sayı olarak görme',
    stem: '5/8 ile 6/9 kesirlerinden hangisi 1\'e daha yakındır?',
    options: [
      { label: 'A', text: 'Eşit uzaklıktadırlar, ikisinde de 3 eksik', isCorrect: false },
      { label: 'B', text: '6/9', isCorrect: true },
      { label: 'C', text: '5/8, çünkü sayıları daha küçük', isCorrect: false },
      { label: 'D', text: 'Paydalar farklı olduğu için karşılaştırılamaz', isCorrect: false },
    ],
  },
};

export function fallbackSuggestion(input: SuggestInput, reason: string): SuggestResult {
  const { kind, misconception: m } = input;
  const generic: Draft =
    kind === 'activity'
      ? {
          title: `Alternatif etkinlik: ${m.title}`,
          minutes: 5,
          steps: [
            `(1 dk) "${m.title}" düşüncesini içeren hatalı bir örnek çözümü tahtaya yazın.`,
            '(2 dk) Eşler, somut model (şerit/şekil) kullanarak çözümün neden hatalı olduğunu göstersin.',
            '(1 dk) Sınıf birlikte doğru kuralı tek cümleyle yazsın.',
            '(1 dk) Benzer yeni bir örnekle hızlı kontrol yapın.',
          ],
        }
      : { title: `Ek soru taslağı: ${m.title}`, stem: m.description, options: [] };
  const draft = (kind === 'activity' ? FALLBACK_ACTIVITIES : FALLBACK_QUESTIONS)[m.id] ?? generic;
  return {
    source: 'fallback',
    kind,
    misconceptionId: m.id,
    status: 'taslak',
    notice: NOTICE,
    draft: structuredClone(draft),
    fallbackReason: reason,
  };
}

export function buildPrompt({ kind, objective, misconception: m, stat }: SuggestInput): string {
  const ctx = stat
    ? `Sınıfta öğrencilerin %${Math.round(stat.prevalence * 100)}'i bu yanılgıyı gösterdi; ${stat.blindSpotCount} yanıt "emin ama yanlış".`
    : '';
  const task =
    kind === 'activity'
      ? 'Bu yanılgıyı gidermek için, mevcut karttan FARKLI, materyali basit (kâğıt, tahta), 5 dakikalık bir sınıf içi etkinlik öner. JSON: {"title": string, "minutes": 5, "steps": string[] (3-5 adım, her biri "(x dk)" ile başlasın)}'
      : 'Bu yanılgıyı ortaya çıkaracak, 4 şıklı (A-D), tek doğru cevaplı yeni bir çoktan seçmeli soru yaz; yanlış şıklar yanılgıyı yansıtsın. JSON: {"title": string, "stem": string, "options": [{"label": "A", "text": string, "isCorrect": boolean}]}';
  return [
    `Sen Türkiye'de ${objective.grade}. sınıf ${objective.subject} öğretmenlerine yardım eden bir öğretim tasarımcısısın.`,
    `Kazanım: ${objective.title}.`,
    `Kavram yanılgısı (${m.id}): ${m.title}. ${m.description}`,
    `Mevcut müdahale kartı: ${m.interventionTitle}.`,
    ctx,
    task,
    'Yalnızca geçerli JSON döndür. Türkçe yaz. Öğrenci adı kullanma.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** AI çıktısını doğrular; şema dışıysa null döner. */
export function parseDraft(kind: SuggestKind, text: string): Draft | null {
  let obj: unknown;
  try {
    obj = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return null;
  }
  if (typeof obj !== 'object' || obj === null) return null;
  const d = obj as Record<string, unknown>;
  if (typeof d.title !== 'string' || !d.title.trim()) return null;
  if (kind === 'activity') {
    if (!Array.isArray(d.steps) || d.steps.length < 2 || !d.steps.every((s) => typeof s === 'string')) return null;
    return { title: d.title, minutes: 5, steps: d.steps as string[] };
  }
  if (typeof d.stem !== 'string' || !Array.isArray(d.options) || d.options.length !== 4) return null;
  const options = d.options as DraftOption[];
  if (!options.every((o) => typeof o?.text === 'string' && typeof o?.isCorrect === 'boolean')) return null;
  if (options.filter((o) => o.isCorrect).length !== 1) return null;
  return {
    title: d.title,
    stem: d.stem,
    options: options.map((o, i) => ({ label: 'ABCD'[i], text: o.text, isCorrect: o.isCorrect })),
  };
}

const SUGGEST_GEMINI_CHAIN = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];

export const suggest: SuggestFn = async (input, opts = {}) => {
  const apiKey = opts.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) return fallbackSuggestion(input, 'API anahtarı tanımlı değil (GEMINI_API_KEY).');
  const preferred = opts.model ?? process.env.GEMINI_MODEL;
  const models = preferred ? [...new Set([preferred, ...SUGGEST_GEMINI_CHAIN])] : SUGGEST_GEMINI_CHAIN;
  const fetchImpl = opts.fetchImpl ?? fetch;
  let lastReason = 'AI servisine ulaşılamadı.';

  for (const model of models) {
    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: buildPrompt(input) }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.7 },
          }),
          signal: AbortSignal.timeout(opts.timeoutMs ?? 20000),
        }
      );
      if (!res.ok) {
        lastReason = `AI servisi hata döndü (HTTP ${res.status}).`;
        if (res.status === 503 || res.status === 429 || res.status === 404) continue;
        return fallbackSuggestion(input, lastReason);
      }
      const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      const draft = parseDraft(input.kind, text);
      if (!draft) {
        lastReason = 'AI yanıtı beklenen biçimde değildi.';
        continue;
      }
      return { source: 'ai', kind: input.kind, misconceptionId: input.misconception.id, status: 'taslak', notice: NOTICE, draft };
    } catch (e) {
      lastReason = e instanceof Error && e.name === 'TimeoutError' ? 'AI servisi zaman aşımına uğradı.' : 'AI servisine ulaşılamadı.';
      return fallbackSuggestion(input, lastReason);
    }
  }
  return fallbackSuggestion(input, lastReason);
};
