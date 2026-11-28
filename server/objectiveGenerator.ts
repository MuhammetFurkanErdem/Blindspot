// Öğretmen Onaylı Kazanım & Soru Üretim Motoru.
// - GEMINI_API_KEY veya OPENAI_API_KEY tanımlıysa yapılandırılmış JSON taslak üretir.
// - Anahtar yoksa, ağ/zaman aşımı (15 sn) hatası olursa veya şema geçersizse güvenli fallback döner.
// - Asla veritabanına doğrudan yazmaz; kayıt yalnızca öğretmenin /api/objectives/confirm onayıyla yapılır.
import { createHash } from 'node:crypto';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { OPTION_LABELS, type OptionLabel } from '../shared/types.js';
import type { DB } from './db.js';
import {
  searchKnowledgeChunks,
  toRagSourceSummaries,
  type KnowledgeSearchHit,
  type RagSourceSummary,
} from './rag.js';

export interface DraftMisconception {
  code: string; // M1, M2, M3...
  label: string;
  description: string;
  /** Türkiye Yüzyılı Maarif Modeli Alan Becerisi etiketi (opsiyonel) */
  skillTag?: string | null;
  interventionTitle: string;
  interventionMinutes: number;
  interventionSteps: string[];
}

export interface DraftOptionItem {
  label: OptionLabel;
  text: string;
  isCorrect: boolean;
  misconceptionCode: string | null;
}

export interface DraftQuestionItem {
  stem: string;
  topicTag: string;
  targetMisconceptionCode?: string | null;
  options: DraftOptionItem[];
}

export interface ObjectiveDraft {
  subject: string;
  grade: number;
  code: string;
  title: string;
  description: string;
  misconceptions: DraftMisconception[];
  diagnosticItems: DraftQuestionItem[];
  transferItems: DraftQuestionItem[];
}

export interface GenerateObjectiveInput {
  subject: string;
  grade: number;
  code?: string;
  objectiveText?: string;
  pdfBase64?: string;
  pdfFilename?: string;
  /** Ham PDF veya fotoğraf (image/png, image/jpeg, image/webp) eki */
  attachmentBase64?: string;
  attachmentMimeType?: string;
  attachmentFilename?: string;
  questionCount?: number;
  retestCount?: number;
  /** Türkiye Yüzyılı Maarif Modeli bağlam ve alan becerisi modu (varsayılan: true) */
  maarifMode?: boolean;
}

export interface GenerateObjectiveResult {
  source: 'ai' | 'cache' | 'fallback';
  provider?: 'gemini' | 'openai';
  model?: string;
  cacheKey?: string;
  status: 'taslak';
  notice: string;
  fallbackReason?: string;
  /** Backend'de oluşan gerçek hata ayrıntısı (UI ve loglama için) */
  error_detail?: string;
  /** RAG aramasından (JSON Tool veya güvenlik ağı enjeksiyonu) yararlanılan bilgi kaynakları */
  rag_sources?: RagSourceSummary[];
  draft: ObjectiveDraft;
}

export type SearchCurriculumContextFn = (query: string, topK?: number) => Promise<KnowledgeSearchHit[]>;

export interface GenerateObjectiveOptions {
  geminiApiKey?: string;
  openaiApiKey?: string;
  geminiModel?: string;
  openaiModel?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** SQLite knowledge_chunks araması için DB örneği */
  db?: DB;
  /** Özel RAG arama yürütücüsü (test/DI için) */
  searchCurriculumContext?: SearchCurriculumContextFn;
}

/** OpenAI / standart JSON Schema biçiminde RAG arama aracı tanımı */
export const SEARCH_CURRICULUM_TOOL_SCHEMA = {
  name: 'search_curriculum_context',
  description:
    'Kör Nokta SQLite bilgi tabanında (Türkiye Yüzyılı Maarif Modeli soru yazım rehberi, doğrulanmış kavram yanılgısı bankası ve öğretmenin yüklediği ders kaynakları) vektörel arama yaparak en alakalı bağlam parçalarını getirir.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Aranacak ders, kazanım, konu veya kavram yanılgısı sorgusu.',
      },
      top_k: {
        type: 'integer',
        description: 'Döndürülecek en alakalı parça sayısı (varsayılan 4, en fazla 6).',
      },
    },
    required: ['query'],
  },
} as const;

/** Gemini v1beta functionDeclarations biçiminde RAG arama aracı tanımı */
export const GEMINI_SEARCH_CURRICULUM_TOOL = {
  name: SEARCH_CURRICULUM_TOOL_SCHEMA.name,
  description: SEARCH_CURRICULUM_TOOL_SCHEMA.description,
  parameters: {
    type: 'OBJECT',
    properties: {
      query: {
        type: 'STRING',
        description: SEARCH_CURRICULUM_TOOL_SCHEMA.parameters.properties.query.description,
      },
      top_k: {
        type: 'INTEGER',
        description: SEARCH_CURRICULUM_TOOL_SCHEMA.parameters.properties.top_k.description,
      },
    },
    required: ['query'],
  },
} as const;

export type GenerateObjectiveFn = (
  input: GenerateObjectiveInput,
  opts?: GenerateObjectiveOptions
) => Promise<GenerateObjectiveResult>;

export interface ValidationIssue {
  field: string;
  message: string;
}

const DRAFT_NOTICE = 'Bu taslak öğretmen onayı olmadan veritabanına kaydedilmez. İnceleyip düzenledikten sonra onaylayabilirsiniz.';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '');

/** Taslağın mevcut veritabanı şeması ve pedagojik kurallarla birebir uyumunu doğrular. */
export function validateObjectiveDraft(
  raw: unknown
): { ok: true; value: ObjectiveDraft } | { ok: false; errors: ValidationIssue[] } {
  const errors: ValidationIssue[] = [];
  if (!isObj(raw)) return { ok: false, errors: [{ field: 'draft', message: 'Taslak bir nesne olmalı.' }] };

  const subject = str(raw.subject);
  const title = str(raw.title);
  const description = str(raw.description);
  const code = str(raw.code) || 'OZEL';
  const grade = Number(raw.grade);

  if (!subject) errors.push({ field: 'subject', message: 'Ders adı boş olamaz.' });
  if (!title) errors.push({ field: 'title', message: 'Kazanım başlığı boş olamaz.' });
  if (!Number.isInteger(grade) || grade < 1 || grade > 12) {
    errors.push({ field: 'grade', message: 'Sınıf düzeyi 1–12 arası tam sayı olmalı.' });
  }

  const rawMis = Array.isArray(raw.misconceptions) ? raw.misconceptions : [];
  if (rawMis.length < 3 || rawMis.length > 5) {
    errors.push({ field: 'misconceptions', message: '3 ile 5 arasında kavram yanılgısı tanımlanmalı.' });
  }

  const misconceptions: DraftMisconception[] = [];
  const misCodes = new Set<string>();
  rawMis.forEach((m, i) => {
    const f = `misconceptions[${i}]`;
    if (!isObj(m)) {
      errors.push({ field: f, message: 'Yanılgı bir nesne olmalı.' });
      return;
    }
    const mCode = str(m.code).toUpperCase();
    const label = str(m.label ?? m.title);
    const desc = str(m.description);
    const skillTag = str(m.skillTag ?? m.skill_tag) || null;
    const iTitle = str(m.interventionTitle ?? m.intervention_title);
    const iMin = Number(m.interventionMinutes ?? m.intervention_minutes ?? 5);
    const iSteps = Array.isArray(m.interventionSteps ?? m.intervention_steps)
      ? ((m.interventionSteps ?? m.intervention_steps) as unknown[]).map(str).filter(Boolean)
      : [];

    if (!/^M[1-9]$/.test(mCode)) errors.push({ field: `${f}.code`, message: 'Yanılgı kodu M1..M9 biçiminde olmalı.' });
    else if (misCodes.has(mCode)) errors.push({ field: `${f}.code`, message: `Tekrarlı yanılgı kodu: ${mCode}` });
    else misCodes.add(mCode);

    if (!label) errors.push({ field: `${f}.label`, message: 'Yanılgı başlığı boş olamaz.' });
    if (!desc) errors.push({ field: `${f}.description`, message: 'Yanılgı açıklaması boş olamaz.' });
    if (!iTitle) errors.push({ field: `${f}.interventionTitle`, message: 'Müdahale kartı başlığı boş olamaz.' });
    if (iSteps.length < 2) errors.push({ field: `${f}.interventionSteps`, message: 'En az 2 müdahale adımı olmalı.' });

    misconceptions.push({
      code: mCode,
      label,
      description: desc,
      skillTag,
      interventionTitle: iTitle,
      interventionMinutes: Number.isInteger(iMin) && iMin >= 1 && iMin <= 15 ? iMin : 5,
      interventionSteps: iSteps,
    });
  });

  const validateItems = (arr: unknown, kind: 'diagnosticItems' | 'transferItems'): DraftQuestionItem[] => {
    if (!Array.isArray(arr) || arr.length < 1) {
      errors.push({ field: kind, message: `${kind} en az 1 soru içermeli.` });
      return [];
    }
    const out: DraftQuestionItem[] = [];
    arr.forEach((q, i) => {
      const f = `${kind}[${i}]`;
      if (!isObj(q)) {
        errors.push({ field: f, message: 'Soru bir nesne olmalı.' });
        return;
      }
      const stem = str(q.stem);
      const topicTag = str(q.topicTag ?? q.topic_tag ?? q.context) || `Bağlam ${i + 1}`;
      if (!stem) errors.push({ field: `${f}.stem`, message: 'Soru metni boş olamaz.' });

      const rawOpts = Array.isArray(q.options) ? q.options : [];
      if (rawOpts.length !== 4) {
        errors.push({ field: `${f}.options`, message: 'Her sorunun tam 4 şıkkı (A–D) olmalı.' });
        return;
      }

      const opts: DraftOptionItem[] = [];
      let correctCount = 0;
      rawOpts.forEach((o, oi) => {
        if (!isObj(o)) {
          errors.push({ field: `${f}.options[${oi}]`, message: 'Şık bir nesne olmalı.' });
          return;
        }
        const label = OPTION_LABELS[oi];
        const text = str(o.text);
        const isCorrect = Boolean(o.isCorrect ?? o.is_correct);
        const rawCode = o.misconceptionCode ?? o.misconception_code ?? o.misconceptionId;
        const mCode = rawCode === null || rawCode === undefined || str(rawCode) === '' ? null : str(rawCode).toUpperCase();

        if (!text) errors.push({ field: `${f}.options[${oi}].text`, message: `${label} şıkkı metni boş olamaz.` });
        if (isCorrect) {
          correctCount++;
          if (mCode !== null) {
            errors.push({ field: `${f}.options[${oi}]`, message: 'Doğru şıkta yanılgı kodu olmamalı.' });
          }
        } else if (!mCode || !misCodes.has(mCode)) {
          errors.push({
            field: `${f}.options[${oi}].misconceptionCode`,
            message: `Yanlış şık (${label}) geçerli bir yanılgı koduna (${[...misCodes].join(', ')}) bağlı olmalı.`,
          });
        }
        opts.push({ label, text, isCorrect, misconceptionCode: isCorrect ? null : mCode });
      });

      if (correctCount !== 1) {
        errors.push({ field: `${f}.options`, message: `Her soruda tam 1 doğru şık olmalı (bulunan: ${correctCount}).` });
      }

      const rawTarget = q.targetMisconceptionCode ?? q.target_misconception_code;
      let targetCode: string | null = rawTarget ? str(rawTarget).toUpperCase() : null;
      if (kind === 'transferItems') {
        // LLM hedef kodu boş bıraktıysa ilk yanlış şıkkın kodundan türet
        if (!targetCode) targetCode = opts.find((o) => !o.isCorrect)?.misconceptionCode ?? null;
        if (!targetCode || !misCodes.has(targetCode)) {
          errors.push({ field: `${f}.targetMisconceptionCode`, message: 'Transfer sorusu geçerli bir hedef yanılgıya bağlı olmalı.' });
        }
      }

      out.push({ stem, topicTag, targetMisconceptionCode: targetCode, options: opts });
    });
    return out;
  };

  const diagnosticItems = validateItems(raw.diagnosticItems ?? raw.diagnostic_items, 'diagnosticItems');
  const transferItems = validateItems(raw.transferItems ?? raw.transfer_items, 'transferItems');

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { subject, grade, code, title, description, misconceptions, diagnosticItems, transferItems },
  };
}

// ——— Doğrulanmış Fallback Taslakları (API anahtarı yokken / ağ hatasında demo koruması) ———

export const FALLBACK_PRESSURE_DRAFT: ObjectiveDraft = {
  subject: 'Fen Bilimleri',
  grade: 8,
  code: 'F.8.3.1',
  title: 'Katı ve Sıvı Basıncı',
  description: 'Katı basıncını etkileyen değişkenleri (kuvvet, yüzey alanı) ve sıvı basıncını etkileyen değişkenleri (derinlik, yoğunluk) deneyerek analiz eder.',
  misconceptions: [
    {
      code: 'M1',
      label: 'Yüzey alanı arttıkça katı basıncı artar',
      skillTag: 'Bilimsel Çıkarım',
      description: 'Öğrenci temas yüzeyi büyüdükçe ağırlığın daha geniş alana yayıldığını gözden kaçırır; "büyük yüzey = büyük basınç" sanır.',
      interventionTitle: 'Sünger Üzerinde Tuğla Deneyi',
      interventionMinutes: 5,
      interventionSteps: [
        '(1 dk) Aynı kitabı bir süngerin üzerine önce yatay (geniş yüzey), sonra dik (dar yüzey) koyun.',
        '(1 dk) "Hangisinde sünger daha çok battı?" sorusuyla gözlemi tahtaya yazın.',
        '(2 dk) Kuvvet (ağırlık) sabitken yüzey alanı küçüldükçe basıncın arttığını P = G / S ilişkisiyle bağlayın.',
        '(1 dk) Günlük örnek turu: Kar ayakkabısı, bıçak ağzı ve traktör tekerleğini sınıfça sınıflandırın.',
      ],
    },
    {
      code: 'M2',
      label: 'Sıvı basıncı kabın şekline veya toplam sıvı miktarına bağlıdır',
      skillTag: 'Veri Yorumlama',
      description: 'Öğrenci derinlik ve yoğunluk aynıyken geniş kaptaki sıvının daha çok basınç yapacağını düşünür.',
      interventionTitle: 'İnce Bardak mı, Geniş Kova mı?',
      interventionMinutes: 5,
      interventionSteps: [
        '(1 dk) Tahtaya aynı yükseklikte su dolu ince bir boru ve geniş bir kap çizin. "Tabandaki basınç hangisinde büyük?" oylaması yapın.',
        '(2 dk) Pascal prensibini ve P = h · d bağıntısını hatırlatın: Taban basıncı yalnızca derinliğe ve sıvının cinsine bağlıdır.',
        '(1 dk) Baraj duvarlarının neden tabana doğru kalınlaştığını (derinlik artışı) birlikte yorumlayın.',
        '(1 dk) Hızlı kontrol: Aynı derinlikte su ve yağ dolu iki kapta taban basıncını karşılaştırın.',
      ],
    },
    {
      code: 'M3',
      label: 'Kuvvet (ağırlık) ile basıncı aynı kavram sanma',
      skillTag: 'Çözümleme',
      description: 'Öğrenci ağırlık değişmediği sürece basıncın da değişmeyeceğini ya da ağırlığı büyük olanın her zaman daha fazla basınç uygulayacağını sanır.',
      interventionTitle: 'Aynı Ağırlık, İki Farklı İz',
      interventionMinutes: 5,
      interventionSteps: [
        '(1 dk) "Aynı öğrencinin tek ayak ve çift ayak üzerinde durması ağırlığını değiştirir mi?" diye sorun.',
        '(2 dk) Ağırlığın (kuvvetin) sabit kaldığını, ancak temas alanı yarıya indiği için basıncın 2 katına çıktığını gösterin.',
        '(1 dk) "Kuvvet ≠ Basınç; basınç birim yüzeye düşen dik kuvvettir" cümlesini tahtaya yazın.',
        '(1 dk) İki farklı kütle ve yüzey alanıyla 30 saniyelik eşli karşılaştırma yaptırın.',
      ],
    },
  ],
  diagnosticItems: [
    {
      stem: 'Özdeş bir tuğla kum zemine önce geniş yüzeyi, sonra dar yüzeyi üzerine bırakılıyor. Hangi durumda kuma daha derin batar?',
      topicTag: 'Kum zeminde tuğla',
      options: [
        { label: 'A', text: 'Geniş yüzeyde daha derin batar, çünkü temas alanı büyüktür.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'B', text: 'Dar yüzeyde daha derin batar.', isCorrect: true, misconceptionCode: null },
        { label: 'C', text: 'İki durumda da aynı derinlikte batar, çünkü ağırlığı değişmedi.', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'D', text: 'Geniş yüzeyde ağırlık arttığı için basınç artar.', isCorrect: false, misconceptionCode: 'M1' },
      ],
    },
    {
      stem: 'Aynı yükseklikte (20 cm) su ile dolu dar bir silindir ve geniş bir kova düz masada duruyor. Kapların tabanındaki sıvı basınçları nasıl karşılaştırılır?',
      topicTag: 'Kap şekli',
      options: [
        { label: 'A', text: 'Geniş kovada daha çok su olduğu için taban basıncı büyüktür.', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'B', text: 'Dar silindirde yüzey küçük olduğu için sıvı basıncı büyüktür.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'C', text: 'İki kabın tabanındaki sıvı basınçları eşittir.', isCorrect: true, misconceptionCode: null },
        { label: 'D', text: 'Toplam su ağırlığı fazla olan kova her zaman daha çok basınç yapar.', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
    {
      stem: 'Karda yürürken geniş tabanlı kar ayakkabısı giymemizin temel nedeni nedir?',
      topicTag: 'Kar ayakkabısı',
      options: [
        { label: 'A', text: 'Yüzey alanını büyüterek kara uygulanan basıncı azaltmak.', isCorrect: true, misconceptionCode: null },
        { label: 'B', text: 'Ağırlığımızı azaltarak kara uygulanan kuvveti düşürmek.', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'C', text: 'Yüzey alanını büyüterek kara uygulanan basıncı artırmak.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'D', text: 'Karın altındaki sıvı basıncını dengelemek.', isCorrect: false, misconceptionCode: 'M2' },
      ],
    },
    {
      stem: 'Bir su şişesinin farklı yüksekliklerinden (üst, orta, alt) özdeş delikler açılıyor. Su en uzağa hangi delikten fışkırır?',
      topicTag: 'Su şişesi',
      options: [
        { label: 'A', text: 'Üst delikten, çünkü havaya en yakındır.', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'B', text: 'Hepsinden aynı uzaklığa fışkırır, çünkü aynı şişedeki sudur.', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'C', text: 'En alttaki delikten, çünkü derinlik arttıkça sıvı basıncı artar.', isCorrect: true, misconceptionCode: null },
        { label: 'D', text: 'Orta delikten, çünkü şişenin ağırlık merkezi oradadır.', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
    {
      stem: 'Ağırlığı 600 N olan bir öğrenci düz zeminde iki ayağı yerine tek ayağı üzerinde durursa hangisi gerçekleşir?',
      topicTag: 'Tek ayak duruşu',
      options: [
        { label: 'A', text: 'Ağırlığı iki katına çıkar, basıncı değişmez.', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'B', text: 'Ağırlığı değişmez, zemine uyguladığı basınç iki katına çıkar.', isCorrect: true, misconceptionCode: null },
        { label: 'C', text: 'Temas alanı küçüldüğü için zemine uyguladığı basınç yarıya iner.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'D', text: 'Ağırlığı aynı kaldığı için basıncı da değişmez.', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
    {
      stem: 'Özdeş iki kaptan birinde 10 cm derinlikte su, diğerinde 10 cm derinlikte zeytinyağı (yoğunluğu sudan küçük) vardır. Taban basınçları için ne söylenir?',
      topicTag: 'Sıvı yoğunluğu',
      options: [
        { label: 'A', text: 'Derinlikleri eşit olduğu için basınçları eşittir.', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'B', text: 'Su dolu kabın tabanındaki basınç daha büyüktür.', isCorrect: true, misconceptionCode: null },
        { label: 'C', text: 'Kapların taban alanları eşit olduğu için basınç değişmez.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'D', text: 'Zeytinyağı daha kıvamlı olduğu için daha büyük basınç yapar.', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
  ],
  transferItems: [
    {
      stem: 'İş makinelerinin çamurlu arazide batmaması için ince tekerlek yerine geniş palet kullanılması hangi ilkeyle açıklanır?',
      topicTag: 'Paletli iş makinesi',
      targetMisconceptionCode: 'M1',
      options: [
        { label: 'A', text: 'Yüzey alanı arttıkça zemine uygulanan basınç artar.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'B', text: 'Yüzey alanı büyütülerek zemine uygulanan basınç azaltılır.', isCorrect: true, misconceptionCode: null },
        { label: 'C', text: 'Paletler iş makinesinin ağırlığını azaltır.', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'D', text: 'Çamurun içindeki sıvı basıncı yüzeye bağlıdır.', isCorrect: false, misconceptionCode: 'M2' },
      ],
    },
    {
      stem: 'Bir baraj gölünde duvarın alt kısmı üst kısmına göre çok daha kalın inşa edilir. Bunun temel sebebi nedir?',
      topicTag: 'Baraj duvarı',
      targetMisconceptionCode: 'M2',
      options: [
        { label: 'A', text: 'Derinlik arttıkça sıvı basıncının artması.', isCorrect: true, misconceptionCode: null },
        { label: 'B', text: 'Gölün yüzey alanının üstte daha geniş olması.', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'C', text: 'Kalın duvarın yüzey alanını büyüterek basıncı artırması.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'D', text: 'Suyun yalnızca toplam kütlesinin duvarı itmesi.', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
    {
      stem: 'Kütleleri eşit iki kutudan A kutusunun taban alanı 2 m², B kutusunun taban alanı 1 m² dir. Zemine uyguladıkları kuvvet ve basınç için hangisi doğrudur?',
      topicTag: 'Depo kutuları',
      targetMisconceptionCode: 'M3',
      options: [
        { label: 'A', text: 'Ağırlıkları eşit olduğundan basınçları da eşittir.', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'B', text: 'A kutusunun tabanı geniş olduğu için basıncı büyüktür.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'C', text: 'Zemine uyguladıkları dik kuvvetler eşit, B kutusunun basıncı A’nın iki katıdır.', isCorrect: true, misconceptionCode: null },
        { label: 'D', text: 'B kutusunun ağırlığı A kutusunun iki katıdır.', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
  ],
};

export const FALLBACK_RATIO_DRAFT: ObjectiveDraft = {
  subject: 'Matematik',
  grade: 7,
  code: 'M.7.1.4',
  title: 'Oran ve Orantı',
  description: 'İki çokluğun oranını yazar, doğru ve ters orantıyı ayırt eder ve oran-orantı problemlerini çözer.',
  misconceptions: [
    {
      code: 'M1',
      label: 'Çarpımsal ilişki yerine toplamsal fark kullanma',
      skillTag: 'Matematiksel Muhakeme',
      description: 'Öğrenci 2/3 oranını büyütürken her iki terime aynı sayıyı ekler (2+2 / 3+2 = 4/5) ve oranın korunduğunu sanır.',
      interventionTitle: 'Boya Karışımı Ton Kontrolü',
      interventionMinutes: 5,
      interventionSteps: [
        '(1 dk) Tahtaya "2 ölçek mavi + 3 ölçek sarı = yeşil tonu" yazın. "İkisine de 2 ölçek eklersek (4 mavi, 5 sarı) aynı ton olur mu?" diye sorun.',
        '(2 dk) 2/3 = 4/6 = 6/9 tablosunu birlikte doldurun; oranın ancak aynı sayıyla ÇARPILINCA korunduğunu vurgulayın.',
        '(1 dk) 4/5 ile 4/6 kesirlerini karşılaştırarak toplama yapıldığında mavinin baskınlaştığını gösterin.',
        '(1 dk) Hızlı tur: 3:5 oranına denk 2 yeni oran yazdırın.',
      ],
    },
    {
      code: 'M2',
      label: 'Ters orantıyı doğru orantı gibi çözme',
      skillTag: 'Modelleme',
      description: 'İşçi sayısı arttığında işin bitme süresinin de artacağını düşünerek doğru orantı kurar.',
      interventionTitle: 'Sınıf Temizliği Mantık Testi',
      interventionMinutes: 5,
      interventionSteps: [
        '(1 dk) "2 öğrenci sınıfı 10 dakikada topluyorsa 4 öğrenci 20 dakikada mı toplar?" sorusuyla çelişkiyi yakalayın.',
        '(2 dk) Doğru orantıda iki çokluk birlikte artar (bölüm sabit), ters orantıda biri artarken diğeri azalır (çarpım sabit: 2×10 = 4×5).',
        '(1 dk) Tahtada 3 günlük durumu (hız–süre, ürün–fiyat, musluk–dolma süresi) doğru/ters diye sınıflandırın.',
        '(1 dk) Çıkış sorusu: 3 musluk havuzu 8 saatte dolduruyorsa 6 musluk kaç saatte doldurur?',
      ],
    },
    {
      code: 'M3',
      label: 'Oran yazarken parça–parça ile parça–bütün ayrımını karıştırma',
      skillTag: 'Matematiksel Temsil',
      description: 'Kız/erkek oranı 2/3 verildiğinde kızların tüm sınıfa oranını 2/3 sanır (doğrusu 2/5).',
      interventionTitle: 'Parça mı, Bütün mü? Şerit Modeli',
      interventionMinutes: 5,
      interventionSteps: [
        '(1 dk) Tahtaya 2 mavi, 3 turuncu kutu çizin. "Mavilerin turunculara oranı?" (2/3) ve "Mavilerin TÜMÜNE oranı?" (2/5) sorularını yan yana sorun.',
        '(2 dk) Bütünün 2 + 3 = 5 parça olduğunu kutuları sayarak gösterin.',
        '(1 dk) Kural kartı: "Paydaya kimin yazıldığını sorudan mutlaka altını çizerek oku."',
        '(1 dk) Eşli görev: 3 kırmızı, 4 beyaz top için iki oranı da ayrı ayrı yazdırın.',
      ],
    },
  ],
  diagnosticItems: [
    {
      stem: 'Bir limonata tarifinde 2 bardak limon suyuna 5 bardak su karıştırılıyor. Aynı tatta 6 bardak limon suyu için kaç bardak su gerekir?',
      topicTag: 'Limonata tarifi',
      options: [
        { label: 'A', text: '9 bardak (her ikisine 4 eklenir)', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'B', text: '15 bardak', isCorrect: true, misconceptionCode: null },
        { label: 'C', text: '7 bardak (2 + 5 = 7)', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'D', text: '10 bardak', isCorrect: false, misconceptionCode: 'M2' },
      ],
    },
    {
      stem: 'Bir sınıfta kız öğrencilerin erkek öğrencilere oranı 2/3 tür. Kız öğrencilerin TÜM sınıfa oranı kaçtır?',
      topicTag: 'Sınıf mevcudu',
      options: [
        { label: 'A', text: '2/3', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'B', text: '3/5', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'C', text: '2/5', isCorrect: true, misconceptionCode: null },
        { label: 'D', text: '4/5', isCorrect: false, misconceptionCode: 'M1' },
      ],
    },
    {
      stem: 'Özdeş 4 işçi bir duvarı 12 günde örüyor. Aynı hızda çalışan 8 işçi bu duvarı kaç günde örer?',
      topicTag: 'İşçi-gün',
      options: [
        { label: 'A', text: '24 gün (işçi iki katına çıktığı için gün de iki katına çıkar)', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'B', text: '16 gün (4 eklendiği için 4 eklenir)', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'C', text: '6 gün', isCorrect: true, misconceptionCode: null },
        { label: 'D', text: '8 gün', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
    {
      stem: '3/4 oranına denk bir oran oluşturmak isteyen Kerem, pay ve paydaya 2 ekleyerek 5/6 yazıyor. Kerem’in işlemi için hangisi doğrudur?',
      topicTag: 'Denk oran',
      options: [
        { label: 'A', text: 'Doğrudur, iki terime aynı sayı eklenirse oran değişmez.', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'B', text: 'Yanlıştır; denk oran için iki terim aynı sayıyla çarpılmalı veya bölünmelidir.', isCorrect: true, misconceptionCode: null },
        { label: 'C', text: 'Doğrudur, çünkü 5/6 ters orantılıdır.', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'D', text: 'Yanlıştır, doğrusu 3/7 olmalıdır.', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
    {
      stem: 'Saatte 60 km hızla giden bir araç bir yolu 4 saatte alıyor. Aynı yolu saatte 80 km hızla kaç saatte alır?',
      topicTag: 'Hız-zaman',
      options: [
        { label: 'A', text: '3 saat', isCorrect: true, misconceptionCode: null },
        { label: 'B', text: '5,3 saat (hız arttığı için süre de artar)', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'C', text: '6 saat (hız 20 arttı, süre 2 artar)', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'D', text: '4 saat', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
    {
      stem: 'Bir sepette 4 elma ve 6 armut vardır. Elmaların sepetteki toplam meyve sayısına oranı kaçtır?',
      topicTag: 'Meyve sepeti',
      options: [
        { label: 'A', text: '4/6', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'B', text: '6/10', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'C', text: '4/10', isCorrect: true, misconceptionCode: null },
        { label: 'D', text: '5/7', isCorrect: false, misconceptionCode: 'M1' },
      ],
    },
  ],
  transferItems: [
    {
      stem: 'Bir ressam 3 ölçek kırmızı ve 4 ölçek beyaz boya ile pembe elde ediyor. 9 ölçek kırmızı boya kullandığında aynı tonu yakalamak için kaç ölçek beyaz gerekir?',
      topicTag: 'Boya karışımı',
      targetMisconceptionCode: 'M1',
      options: [
        { label: 'A', text: '10 ölçek (ikisine de 6 eklenir)', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'B', text: '12 ölçek', isCorrect: true, misconceptionCode: null },
        { label: 'C', text: '7 ölçek', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'D', text: '1,3 ölçek', isCorrect: false, misconceptionCode: 'M2' },
      ],
    },
    {
      stem: 'Özdeş 3 musluk boş bir depoyu 6 saatte dolduruyor. Bu musluklardan 9 tanesi birlikte açılırsa depo kaç saatte dolar?',
      topicTag: 'Havuz muslukları',
      targetMisconceptionCode: 'M2',
      options: [
        { label: 'A', text: '18 saat', isCorrect: false, misconceptionCode: 'M2' },
        { label: 'B', text: '12 saat', isCorrect: false, misconceptionCode: 'M1' },
        { label: 'C', text: '2 saat', isCorrect: true, misconceptionCode: null },
        { label: 'D', text: '3 saat', isCorrect: false, misconceptionCode: 'M3' },
      ],
    },
    {
      stem: 'Bir kutuda 5 mavi ve 3 sarı bilye vardır. Sarı bilyelerin kutudaki TÜM bilyelere oranı nedir?',
      topicTag: 'Bilye kutusu',
      targetMisconceptionCode: 'M3',
      options: [
        { label: 'A', text: '3/5', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'B', text: '5/8', isCorrect: false, misconceptionCode: 'M3' },
        { label: 'C', text: '3/8', isCorrect: true, misconceptionCode: null },
        { label: 'D', text: '4/6', isCorrect: false, misconceptionCode: 'M1' },
      ],
    },
  ],
};

export function pickFallbackDraft(
  input: GenerateObjectiveInput,
  reason: string,
  errorDetail?: string
): GenerateObjectiveResult {
  const hay = `${input.subject} ${input.objectiveText ?? ''} ${input.attachmentFilename ?? input.pdfFilename ?? ''} ${input.code ?? ''}`.toLocaleLowerCase('tr-TR');
  const base = hay.includes('oran') ? FALLBACK_RATIO_DRAFT : FALLBACK_PRESSURE_DRAFT;
  const draft: ObjectiveDraft = structuredClone(base);
  const qCount = Math.max(1, Math.min(6, input.questionCount ?? 6));
  const rCount = Math.max(1, Math.min(3, input.retestCount ?? 3));
  draft.diagnosticItems = draft.diagnosticItems.slice(0, qCount);
  draft.transferItems = draft.transferItems.slice(0, rCount);
  return {
    source: 'fallback',
    status: 'taslak',
    notice: DRAFT_NOTICE,
    fallbackReason: reason,
    error_detail: errorDetail ?? reason,
    draft,
  };
}

function resolveAttachment(input: GenerateObjectiveInput): { base64: string; mimeType: string; filename: string } | null {
  if (input.attachmentBase64) {
    return {
      base64: input.attachmentBase64,
      mimeType: input.attachmentMimeType || 'application/pdf',
      filename: input.attachmentFilename || 'kaynak',
    };
  }
  if (input.pdfBase64) {
    return {
      base64: input.pdfBase64,
      mimeType: 'application/pdf',
      filename: input.pdfFilename || 'kazanim.pdf',
    };
  }
  return null;
}

const normCacheStr = (s?: string) => (s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');

/**
 * Normalize edilmiş girdilerden deterministik SHA-256 önbellek anahtarı üretir.
 * Aynı ders/sınıf/kazanım/soru sayısı/maarif_mode kombinasyonu (ve varsa aynı ek dosya) birebir aynı hash'i verir.
 */
export function computeObjectiveCacheKey(input: GenerateObjectiveInput): string {
  const att = resolveAttachment(input);
  const attHash = att ? createHash('sha256').update(att.base64).digest('hex') : '';
  const payload = JSON.stringify({
    subject: normCacheStr(input.subject),
    grade: Number(input.grade),
    objective_text: normCacheStr(input.objectiveText),
    question_count: Math.max(1, Math.min(6, input.questionCount ?? 6)),
    retest_count: Math.max(1, Math.min(3, input.retestCount ?? 3)),
    maarif_mode: input.maarifMode !== false,
    attachment_hash: attHash,
  });
  return createHash('sha256').update(payload).digest('hex');
}

function buildDefaultRagQuery(input: GenerateObjectiveInput): string {
  return [
    input.subject,
    `${input.grade}. sınıf`,
    input.code ?? '',
    input.objectiveText ?? '',
    input.attachmentFilename ?? input.pdfFilename ?? '',
    input.maarifMode !== false ? 'Maarif Modeli alan becerisi kavram yanılgısı çeldirici' : 'kavram yanılgısı',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();
}

function formatRagContextBlock(hits: KnowledgeSearchHit[]): string {
  if (hits.length === 0) return '';
  const blocks = hits.map(
    (h, idx) => `[${idx + 1}] Kaynak: ${h.source_name} (${h.category}, benzerlik: ${h.score.toFixed(2)})\n${h.content}`
  );
  return `Referans Bilgi Tabanı (RAG Bağlamı — soruları, alan becerilerini ve çeldiricileri bu kaynaklara dayandır):\n${blocks.join('\n\n')}`;
}

function buildObjectivePrompt(
  input: GenerateObjectiveInput,
  ragOpts?: { enableToolHint?: boolean; injectedRagHits?: KnowledgeSearchHit[] }
): string {
  const qCount = Math.max(1, Math.min(6, input.questionCount ?? 6));
  const rCount = Math.max(1, Math.min(3, input.retestCount ?? 3));
  const maarifMode = input.maarifMode !== false;
  const att = resolveAttachment(input);
  const sourceLines = att
    ? [
        `Ekli ${att.mimeType.startsWith('image/') ? 'fotoğrafı' : 'PDF belgesini'} (${att.filename}) doğrudan incele.`,
        input.objectiveText?.trim() ? `Not: ${input.objectiveText.trim()}` : '',
      ].filter(Boolean)
    : [`Kazanım: ${input.objectiveText ?? ''}`];
  const maarifRules = maarifMode
    ? [
        `Türkiye Yüzyılı Maarif Modeli Kuralları:`,
        `- Ezbere dayalı "tanım sor / düz işlem yap" soruları yerine günlük hayat bağlamı ve senaryo temelli sorular üret.`,
        `- Her kavram yanılgısı için ilgili bir Maarif Alan Becerisi etiketi ("skill_tag") yaz (ör. "Matematiksel Muhakeme", "Bilimsel Çıkarım", "Veri Yorumlama", "Modelleme", "Çözümleme").`,
        `- Çeldiriciler rastgele yanlış sayılar değil, öğrencinin kavramsal düşünme hatasını yakalayan anlamlı ifadeler olsun.`,
      ]
    : [];
  const toolLines = ragOpts?.enableToolHint
    ? [
        `Bilgi Tabanı Aracı: Final JSON taslağını üretmeden önce "search_curriculum_context" aracını çağırarak ilgili Maarif soru yazım rehberi, kavram yanılgısı bankası ve yüklenen ders kaynağından bağlam çek; ardından bu doğrulanmış bağlama dayanarak yalnızca geçerli JSON üret.`,
      ]
    : [];
  const injectedBlock = ragOpts?.injectedRagHits?.length ? [formatRagContextBlock(ragOpts.injectedRagHits)] : [];
  return [
    `MEB ölçme-değerlendirme uzmanı gibi davran. Yalnızca geçerli Türkçe JSON döndür.`,
    `Ders: ${input.subject} | Sınıf: ${input.grade} | Kod: ${input.code || 'OZEL'}`,
    ...sourceLines,
    ...maarifRules,
    ...toolLines,
    ...injectedBlock,
    `İstenen: 3 kavram yanılgısı (M1..M3, her biri 4 kısa adımlı 5 dk etkinlik), ${qCount} ana soru (diagnosticItems) ve farklı bağlamlarda ${rCount} transfer sorusu (transferItems).`,
    `Kural: Her soruda 4 şık (A,B,C,D), TAM 1 doğru şık (isCorrect:true, misconceptionCode:null), 3 yanlış şık (isCorrect:false, misconceptionCode:"M1"|"M2"|"M3"). Transfer sorusunda targetMisconceptionCode zorunlu.`,
    `JSON: {"subject":str,"grade":num,"code":str,"title":str,"description":str,"misconceptions":[{"code":"M1","label":str,"description":str,"skill_tag":str|null,"interventionTitle":str,"interventionMinutes":5,"interventionSteps":[str]}],"diagnosticItems":[{"stem":str,"topicTag":str,"options":[{"label":"A","text":str,"isCorrect":bool,"misconceptionCode":str|null}]}],"transferItems":[{"stem":str,"topicTag":str,"targetMisconceptionCode":"M1","options":[...]}]}`,
  ].join('\n');
}

function parseJsonLoose(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  return JSON.parse(cleaned);
}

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

interface GeminiPart {
  text?: string;
  functionCall?: { name?: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  inlineData?: { mimeType: string; data: string };
}

interface GeminiResponsePayload {
  candidates?: {
    content?: {
      role?: string;
      parts?: GeminiPart[];
    };
  }[];
}

interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface OpenAiResponsePayload {
  choices?: {
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: OpenAiToolCall[];
    };
  }[];
}

function parseAndValidateDraft(
  rawText: string,
  model: string
): { ok: true; draft: ObjectiveDraft } | { ok: false; reason: string; detail: string } {
  let parsed: unknown;
  try {
    parsed = parseJsonLoose(rawText);
  } catch (e) {
    return {
      ok: false,
      reason: 'AI yanıtı geçerli JSON biçiminde değildi.',
      detail: `JSON parse hatası (${model}): ${e instanceof Error ? e.message : String(e)} | Ham: ${rawText.slice(0, 200)}`,
    };
  }
  const validated = validateObjectiveDraft(parsed);
  if (!validated.ok) {
    const summary = validated.errors.slice(0, 3).map((x) => `${x.field}: ${x.message}`).join(' ; ');
    return {
      ok: false,
      reason: `AI yanıtı şema doğrulamasından geçemedi (${validated.errors[0]?.message ?? 'geçersiz şema'}).`,
      detail: `${model}: ${summary}`,
    };
  }
  return { ok: true, draft: validated.value };
}

async function executeSearchTool(
  searchFn: SearchCurriculumContextFn,
  rawArgs: Record<string, unknown> | undefined,
  input: GenerateObjectiveInput
): Promise<KnowledgeSearchHit[]> {
  const rawQuery = typeof rawArgs?.query === 'string' ? rawArgs.query.trim() : '';
  const query = rawQuery || buildDefaultRagQuery(input);
  const rawTopK = Number(rawArgs?.top_k);
  const topK = Number.isFinite(rawTopK) && rawTopK >= 1 ? Math.min(6, Math.floor(rawTopK)) : 4;
  try {
    return await searchFn(query, topK);
  } catch {
    return [];
  }
}

export const generateObjectiveDraft: GenerateObjectiveFn = async (input, opts = {}) => {
  const geminiKey = opts.geminiApiKey ?? process.env.GEMINI_API_KEY;
  const openaiKey = opts.openaiApiKey ?? process.env.OPENAI_API_KEY;
  if (!geminiKey && !openaiKey) {
    const detail = 'API anahtarı tanımlı değil (GEMINI_API_KEY veya OPENAI_API_KEY).';
    return pickFallbackDraft(input, detail, detail);
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 60000;
  const att = resolveAttachment(input);

  const searchFn: SearchCurriculumContextFn | null =
    opts.searchCurriculumContext ??
    (opts.db
      ? (q, topK = 4) =>
          searchKnowledgeChunks(opts.db!, q, topK, undefined, {
            geminiApiKey: geminiKey,
            openaiApiKey: openaiKey,
            fetchImpl,
            timeoutMs: Math.min(timeoutMs, 8000),
          })
      : null);

  const fail = (reason: string, detail: string) => {
    console.error(`[AI generate-objective] ${reason} — ${detail}`);
    return pickFallbackDraft(input, reason, detail);
  };

  let lastReason = 'AI servisine ulaşılamadı.';
  let lastDetail = '';

  const buildGeminiParts = (promptText: string): GeminiPart[] => {
    const parts: GeminiPart[] = [];
    if (att) parts.push({ inlineData: { mimeType: att.mimeType, data: att.base64 } });
    parts.push({ text: promptText });
    return parts;
  };

  // 1. Gemini (otomatik model zinciri + search_curriculum_context JSON Tool + güvenlik ağı)
  if (geminiKey) {
    const models = buildGeminiChain(opts.geminiModel);

    const callGemini = (model: string, body: Record<string, unknown>) =>
      fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        }
      );

    for (const model of models) {
      try {
        const baseGenConfig: Record<string, unknown> = {
          temperature: 0.3,
          ...(model.includes('lite') ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
        };
        const jsonGenConfig: Record<string, unknown> = {
          ...baseGenConfig,
          responseMimeType: 'application/json',
        };

        // RAG bağlayıcısı yoksa mevcut tek turlu Structured JSON akışı
        if (!searchFn) {
          const prompt = buildObjectivePrompt(input);
          const res = await callGemini(model, {
            contents: [{ role: 'user', parts: buildGeminiParts(prompt) }],
            generationConfig: jsonGenConfig,
          });
          if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            lastReason = `Gemini servisi hata döndü (HTTP ${res.status}).`;
            lastDetail = `HTTP ${res.status} (${model}): ${errBody.slice(0, 300)}`;
            if (res.status === 503 || res.status === 429 || res.status === 404) {
              console.warn(`[AI generate-objective] ${model} HTTP ${res.status}, sonraki modele geçiliyor...`);
              continue;
            }
            break;
          }
          const data = (await res.json()) as GeminiResponsePayload;
          const rawText = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
          const check = parseAndValidateDraft(rawText, model);
          if (!check.ok) {
            lastReason = check.reason;
            lastDetail = check.detail;
            continue;
          }
          return {
            source: 'ai',
            provider: 'gemini',
            model,
            status: 'taslak',
            notice: DRAFT_NOTICE,
            draft: check.draft,
          };
        }

        // RAG + JSON Tool Calling akışı
        const collectedHits: KnowledgeSearchHit[] = [];
        let needsSafetyNet = false;
        const toolPrompt = buildObjectivePrompt(input, { enableToolHint: true });
        const contents: Record<string, unknown>[] = [{ role: 'user', parts: buildGeminiParts(toolPrompt) }];

        const res1 = await callGemini(model, {
          contents,
          tools: [{ functionDeclarations: [GEMINI_SEARCH_CURRICULUM_TOOL] }],
          toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
          generationConfig: baseGenConfig,
        });

        if (!res1.ok) {
          const errBody = await res1.text().catch(() => '');
          lastReason = `Gemini servisi hata döndü (HTTP ${res1.status}).`;
          lastDetail = `HTTP ${res1.status} (${model}): ${errBody.slice(0, 300)}`;
          if (res1.status === 503 || res1.status === 429 || res1.status === 404) {
            console.warn(`[AI generate-objective] ${model} HTTP ${res1.status}, sonraki modele geçiliyor...`);
            continue;
          }
          if (res1.status === 400) {
            // Model/uç nokta tool calling desteklemiyorsa güvenlik ağına geç
            needsSafetyNet = true;
          } else {
            break;
          }
        } else {
          const data1 = (await res1.json()) as GeminiResponsePayload;
          const parts1 = data1.candidates?.[0]?.content?.parts ?? [];
          const fnCalls = parts1.filter((p) => p.functionCall && typeof p.functionCall.name === 'string');

          if (fnCalls.length > 0) {
            // 1. Modelin tool çağrısını yürüt ve tool_response ile 2. turda Structured JSON al
            contents.push({ role: 'model', parts: parts1 });
            const responseParts: GeminiPart[] = [];
            for (const part of fnCalls) {
              const name = part.functionCall!.name!;
              if (name === SEARCH_CURRICULUM_TOOL_SCHEMA.name) {
                const hits = await executeSearchTool(searchFn, part.functionCall?.args, input);
                collectedHits.push(...hits);
                responseParts.push({
                  functionResponse: {
                    name,
                    response: {
                      results: hits.map((h) => ({
                        source_name: h.source_name,
                        category: h.category,
                        score: h.score,
                        content: h.content,
                      })),
                    },
                  },
                });
              } else {
                responseParts.push({
                  functionResponse: { name, response: { error: `Bilinmeyen araç: ${name}` } },
                });
              }
            }
            contents.push({ role: 'user', parts: responseParts });

            const res2 = await callGemini(model, {
              contents,
              generationConfig: jsonGenConfig,
            });
            if (!res2.ok) {
              const errBody = await res2.text().catch(() => '');
              lastReason = `Gemini servisi hata döndü (HTTP ${res2.status}).`;
              lastDetail = `HTTP ${res2.status} (${model}, tool-turn-2): ${errBody.slice(0, 300)}`;
              if (res2.status === 503 || res2.status === 429 || res2.status === 404) continue;
              needsSafetyNet = true;
            } else {
              const data2 = (await res2.json()) as GeminiResponsePayload;
              const rawText2 = data2.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
              const check2 = parseAndValidateDraft(rawText2, model);
              if (check2.ok) {
                return {
                  source: 'ai',
                  provider: 'gemini',
                  model,
                  status: 'taslak',
                  notice: DRAFT_NOTICE,
                  rag_sources: toRagSourceSummaries(collectedHits),
                  draft: check2.draft,
                };
              }
              lastReason = check2.reason;
              lastDetail = check2.detail;
              needsSafetyNet = true;
            }
          } else {
            // Model tool çağırmadan doğrudan yanıt verdiyse JSON olarak doğrula; geçersizse güvenlik ağına düş
            const rawText1 = parts1.map((p) => p.text ?? '').join('');
            const check1 = parseAndValidateDraft(rawText1, model);
            if (check1.ok) {
              return {
                source: 'ai',
                provider: 'gemini',
                model,
                status: 'taslak',
                notice: DRAFT_NOTICE,
                rag_sources: toRagSourceSummaries(collectedHits),
                draft: check1.draft,
              };
            }
            lastReason = check1.reason;
            lastDetail = check1.detail;
            needsSafetyNet = true;
          }
        }

        // Güvenlik ağı: tool calling desteklenmezse veya geçerli JSON dönmezse RAG parçalarını doğrudan prompta enjekte et
        if (needsSafetyNet) {
          if (collectedHits.length === 0) {
            const fallbackHits = await executeSearchTool(searchFn, { query: buildDefaultRagQuery(input), top_k: 4 }, input);
            collectedHits.push(...fallbackHits);
          }
          const safetyPrompt = buildObjectivePrompt(input, { injectedRagHits: collectedHits });
          const resSafe = await callGemini(model, {
            contents: [{ role: 'user', parts: buildGeminiParts(safetyPrompt) }],
            generationConfig: jsonGenConfig,
          });
          if (!resSafe.ok) {
            const errBody = await resSafe.text().catch(() => '');
            lastReason = `Gemini servisi hata döndü (HTTP ${resSafe.status}).`;
            lastDetail = `HTTP ${resSafe.status} (${model}, safety-net): ${errBody.slice(0, 300)}`;
            if (resSafe.status === 503 || resSafe.status === 429 || resSafe.status === 404) continue;
            break;
          }
          const dataSafe = (await resSafe.json()) as GeminiResponsePayload;
          const rawSafe = dataSafe.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
          const checkSafe = parseAndValidateDraft(rawSafe, model);
          if (checkSafe.ok) {
            return {
              source: 'ai',
              provider: 'gemini',
              model,
              status: 'taslak',
              notice: DRAFT_NOTICE,
              rag_sources: toRagSourceSummaries(collectedHits),
              draft: checkSafe.draft,
            };
          }
          lastReason = checkSafe.reason;
          lastDetail = checkSafe.detail;
          continue;
        }
      } catch (e) {
        const isTimeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
        lastReason = isTimeout
          ? `AI servisi ${Math.round(timeoutMs / 1000)} sn zaman aşımına uğradı.`
          : 'AI servisine ulaşılamadı.';
        lastDetail = `${model}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`;
        if (!isTimeout) break;
      }
    }
  }

  // 2. OpenAI (birincil veya Gemini zinciri tükendiğinde yedek sağlayıcı + JSON Tool + güvenlik ağı)
  if (openaiKey) {
    const model = opts.openaiModel ?? process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
    const buildOpenAiUserContent = (promptText: string) =>
      att && att.mimeType.startsWith('image/')
        ? [
            { type: 'image_url', image_url: { url: `data:${att.mimeType};base64,${att.base64}` } },
            { type: 'text', text: promptText },
          ]
        : promptText;

    const callOpenAi = (body: Record<string, unknown>) =>
      fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({ model, temperature: 0.3, ...body }),
        signal: AbortSignal.timeout(timeoutMs),
      });

    try {
      if (!searchFn) {
        const prompt = buildObjectivePrompt(input);
        const res = await callOpenAi({
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: buildOpenAiUserContent(prompt) }],
        });
        if (!res.ok) {
          const errBody = await res.text().catch(() => '');
          return fail(`OpenAI servisi hata döndü (HTTP ${res.status}).`, `HTTP ${res.status} (${model}): ${errBody.slice(0, 300)}`);
        }
        const data = (await res.json()) as OpenAiResponsePayload;
        const rawText = data.choices?.[0]?.message?.content ?? '';
        const check = parseAndValidateDraft(rawText, model);
        if (!check.ok) return fail(check.reason, check.detail);
        return {
          source: 'ai',
          provider: 'openai',
          model,
          status: 'taslak',
          notice: DRAFT_NOTICE,
          draft: check.draft,
        };
      }

      // RAG + OpenAI Function Calling akışı
      const collectedHits: KnowledgeSearchHit[] = [];
      let needsSafetyNet = false;
      const toolPrompt = buildObjectivePrompt(input, { enableToolHint: true });
      const messages: Record<string, unknown>[] = [{ role: 'user', content: buildOpenAiUserContent(toolPrompt) }];

      const res1 = await callOpenAi({
        tools: [{ type: 'function', function: SEARCH_CURRICULUM_TOOL_SCHEMA }],
        tool_choice: 'auto',
        messages,
      });

      if (!res1.ok) {
        const errBody = await res1.text().catch(() => '');
        if (res1.status === 400) {
          needsSafetyNet = true;
        } else {
          return fail(`OpenAI servisi hata döndü (HTTP ${res1.status}).`, `HTTP ${res1.status} (${model}): ${errBody.slice(0, 300)}`);
        }
      } else {
        const data1 = (await res1.json()) as OpenAiResponsePayload;
        const msg1 = data1.choices?.[0]?.message;
        const toolCalls = msg1?.tool_calls ?? [];

        if (toolCalls.length > 0) {
          messages.push({ role: 'assistant', content: msg1?.content ?? null, tool_calls: toolCalls });
          for (const tc of toolCalls) {
            let args: Record<string, unknown> | undefined;
            try {
              args = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
            } catch {
              args = undefined;
            }
            if (tc.function.name === SEARCH_CURRICULUM_TOOL_SCHEMA.name) {
              const hits = await executeSearchTool(searchFn, args, input);
              collectedHits.push(...hits);
              messages.push({
                role: 'tool',
                tool_call_id: tc.id,
                name: tc.function.name,
                content: JSON.stringify({
                  results: hits.map((h) => ({
                    source_name: h.source_name,
                    category: h.category,
                    score: h.score,
                    content: h.content,
                  })),
                }),
              });
            } else {
              messages.push({
                role: 'tool',
                tool_call_id: tc.id,
                name: tc.function.name,
                content: JSON.stringify({ error: `Bilinmeyen araç: ${tc.function.name}` }),
              });
            }
          }

          const res2 = await callOpenAi({
            response_format: { type: 'json_object' },
            messages,
          });
          if (!res2.ok) {
            needsSafetyNet = true;
          } else {
            const data2 = (await res2.json()) as OpenAiResponsePayload;
            const check2 = parseAndValidateDraft(data2.choices?.[0]?.message?.content ?? '', model);
            if (check2.ok) {
              return {
                source: 'ai',
                provider: 'openai',
                model,
                status: 'taslak',
                notice: DRAFT_NOTICE,
                rag_sources: toRagSourceSummaries(collectedHits),
                draft: check2.draft,
              };
            }
            needsSafetyNet = true;
          }
        } else {
          const check1 = parseAndValidateDraft(msg1?.content ?? '', model);
          if (check1.ok) {
            return {
              source: 'ai',
              provider: 'openai',
              model,
              status: 'taslak',
              notice: DRAFT_NOTICE,
              rag_sources: toRagSourceSummaries(collectedHits),
              draft: check1.draft,
            };
          }
          needsSafetyNet = true;
        }
      }

      if (needsSafetyNet) {
        if (collectedHits.length === 0) {
          const fallbackHits = await executeSearchTool(searchFn, { query: buildDefaultRagQuery(input), top_k: 4 }, input);
          collectedHits.push(...fallbackHits);
        }
        const safetyPrompt = buildObjectivePrompt(input, { injectedRagHits: collectedHits });
        const resSafe = await callOpenAi({
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: buildOpenAiUserContent(safetyPrompt) }],
        });
        if (!resSafe.ok) {
          const errBody = await resSafe.text().catch(() => '');
          return fail(`OpenAI servisi hata döndü (HTTP ${resSafe.status}).`, `HTTP ${resSafe.status} (${model}): ${errBody.slice(0, 300)}`);
        }
        const dataSafe = (await resSafe.json()) as OpenAiResponsePayload;
        const checkSafe = parseAndValidateDraft(dataSafe.choices?.[0]?.message?.content ?? '', model);
        if (!checkSafe.ok) return fail(checkSafe.reason, checkSafe.detail);
        return {
          source: 'ai',
          provider: 'openai',
          model,
          status: 'taslak',
          notice: DRAFT_NOTICE,
          rag_sources: toRagSourceSummaries(collectedHits),
          draft: checkSafe.draft,
        };
      }
    } catch (e) {
      const isTimeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      const reason = isTimeout
        ? `AI servisi ${Math.round(timeoutMs / 1000)} sn zaman aşımına uğradı.`
        : 'AI servisine ulaşılamadı.';
      return fail(reason, e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    }
  }

  return fail(lastReason, lastDetail || lastReason);
};

// ——— Hafif PDF / TXT Metin Çıkarıcı (sıfır dış bağımlılık) ———

function decodePdfLiteral(s: string): string {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function extractTextOperators(content: string): string {
  const parts: string[] = [];
  // (metin) Tj veya [(a) -10 (b)] TJ bloklarını yakala
  const tjRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = tjRe.exec(content))) parts.push(decodePdfLiteral(m[1]));

  const arrRe = /\[([^\]]+)\]\s*TJ/g;
  while ((m = arrRe.exec(content))) {
    const inner = m[1];
    const litRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let lm: RegExpExecArray | null;
    const segs: string[] = [];
    while ((lm = litRe.exec(inner))) segs.push(decodePdfLiteral(lm[1]));
    if (segs.length) parts.push(segs.join(''));
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** ZIP arşivinden (DOCX) belirtilen dosyanın ham buffer'ını çıkarır (sıfır dış bağımlılık). */
function readZipEntry(zipBuf: Buffer, targetPath: string): Buffer | null {
  let offset = 0;
  while (offset + 30 <= zipBuf.length) {
    // ZIP Local File Header imzası: PK\x03\x04 (0x04034b50)
    if (zipBuf.readUInt32LE(offset) !== 0x04034b50) break;
    const method = zipBuf.readUInt16LE(offset + 8);
    const compressedSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = zipBuf.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const dataStart = nameStart + nameLen + extraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuf.length) break;

    if (name === targetPath) {
      const slice = zipBuf.subarray(dataStart, dataEnd);
      if (method === 0) return slice;
      if (method === 8) return inflateRawSync(slice);
      return null;
    }
    offset = dataEnd;
  }
  return null;
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

/** .txt, .docx veya .pdf (base64) içeriğinden kazanım metnini çıkarır. */
export function extractTextFromUpload(filename: string, contentBase64: string): string {
  const buf = Buffer.from(contentBase64, 'base64');
  const lower = filename.toLowerCase();

  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    return buf.toString('utf8').trim();
  }

  if (lower.endsWith('.docx')) {
    const docXml = readZipEntry(buf, 'word/document.xml');
    if (!docXml) {
      throw new Error('DOCX dosyası okunamadı (geçersiz Word belgesi).');
    }
    const text = decodeXmlEntities(
      docXml
        .toString('utf8')
        .replace(/<\/w:p>/g, '\n')
        .replace(/<w:tab\/>/g, ' ')
        .replace(/<[^>]+>/g, '')
    )
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim();
    if (!text) {
      throw new Error('DOCX belgesinde metin bulunamadı.');
    }
    return text.slice(0, 6000);
  }

  if (lower.endsWith('.pdf')) {
    const rawLatin = buf.toString('latin1');
    const chunks: string[] = [];

    const direct = extractTextOperators(rawLatin);
    if (direct) chunks.push(direct);

    const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let m: RegExpExecArray | null;
    while ((m = streamRe.exec(rawLatin))) {
      try {
        const streamBuf = Buffer.from(m[1], 'latin1');
        const inflated = inflateSync(streamBuf).toString('latin1');
        const extracted = extractTextOperators(inflated);
        if (extracted) chunks.push(extracted);
      } catch {
        // Sıkıştırılmamış veya farklı filtreli akışları atla
      }
    }

    const joined = chunks.join('\n').replace(/\s+\n/g, '\n').trim();
    if (!joined) {
      throw new Error('PDF içinden seçilebilir metin çıkarılamadı (taranmış görsel olabilir). Metni doğrudan yapıştırabilirsiniz.');
    }
    return joined.slice(0, 6000);
  }

  throw new Error('Yalnızca .pdf, .docx, .txt veya fotoğraf (.png, .jpg) dosyaları desteklenir.');
}
