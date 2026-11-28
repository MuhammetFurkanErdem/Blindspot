// Hafif SQLite Vektörel Arama (RAG) Katmanı — harici vektör sunucusu olmadan çalışır.
// - Metin parçalama (chunkText), embedding (Gemini / OpenAI + deterministik yerel TF/hash fallback)
// - Kosinüs benzerliği (cosineSimilarity) ve SQLite knowledge_chunks araması (searchKnowledgeChunks)
import type { DB } from './db.js';

export type KnowledgeCategory = 'maarif_guide' | 'misconception_bank' | 'uploaded_doc';

export interface KnowledgeChunkRow {
  id: number;
  source_name: string;
  category: KnowledgeCategory;
  content: string;
  embedding_json: string;
  created_at: string;
}

export interface KnowledgeSearchHit {
  id: number;
  source_name: string;
  category: KnowledgeCategory;
  content: string;
  score: number;
}

export interface RagSourceSummary {
  source_name: string;
  category: KnowledgeCategory;
  score: number;
  snippet: string;
}

export interface EmbedOptions {
  geminiApiKey?: string;
  openaiApiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Yalnızca yerel deterministik vektörü kullan (çevrimdışı / hızlı seed / test için) */
  forceLocal?: boolean;
}

export const LOCAL_EMBED_DIMS = 256;

const TR_CHAR_MAP: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  i: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
};

const STOPWORDS = new Set([
  've',
  'veya',
  'ile',
  'icin',
  'için',
  'bir',
  'bu',
  'su',
  'şu',
  'da',
  'de',
  'ki',
  'mi',
  'mı',
  'mu',
  'mü',
  'ne',
  'ya',
  'gibi',
  'daha',
  'en',
  'her',
  'cok',
  'çok',
  'olan',
  'olarak',
  'ama',
  'fakat',
  'ancak',
  'hem',
]);

function foldTurkish(s: string): string {
  return s.replace(/[çğıiöşü]/g, (ch) => TR_CHAR_MAP[ch] ?? ch);
}

/** Deterministik FNV-1a 32-bit hash */
function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Uzun metinleri anlamlı sınırları (paragraf/cümle/kelime) koruyarak örtüşmeli parçalara böler.
 */
export function chunkText(text: string, maxChars = 600, overlap = 100): string[] {
  const cleaned = text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return [];

  const safeMax = Math.max(40, Math.floor(maxChars));
  const safeOverlap = Math.max(0, Math.min(Math.floor(overlap), Math.floor(safeMax / 2)));

  if (cleaned.length <= safeMax) return [cleaned];

  const chunks: string[] = [];
  let start = 0;

  while (start < cleaned.length) {
    let end = Math.min(start + safeMax, cleaned.length);
    if (end < cleaned.length) {
      const windowStr = cleaned.slice(start, end);
      const minBreak = Math.floor(safeMax * 0.55);
      // Öncelik: paragraf sonu -> cümle sonu -> satır sonu -> boşluk
      let breakIdx = windowStr.lastIndexOf('\n\n');
      if (breakIdx < minBreak) {
        const sentenceMatches = [...windowStr.matchAll(/[.!?](?:\s|$)/g)];
        const lastSentence = sentenceMatches.at(-1);
        if (lastSentence && lastSentence.index !== undefined && lastSentence.index + 1 >= minBreak) {
          breakIdx = lastSentence.index + 1;
        }
      }
      if (breakIdx < minBreak) breakIdx = windowStr.lastIndexOf('\n');
      if (breakIdx < minBreak) breakIdx = windowStr.lastIndexOf(' ');
      if (breakIdx >= minBreak) end = start + breakIdx;
    }

    const piece = cleaned.slice(start, end).trim();
    if (piece && chunks[chunks.length - 1] !== piece) {
      chunks.push(piece);
    }

    if (end >= cleaned.length) break;
    const nextStart = Math.max(start + 1, end - safeOverlap);
    // Örtüşmenin kelime ortasından başlamasını önlemek için ileri boşluğa hizala
    if (nextStart > start && nextStart < cleaned.length && !/\s/.test(cleaned[nextStart - 1])) {
      const spaceAfter = cleaned.indexOf(' ', nextStart);
      if (spaceAfter !== -1 && spaceAfter < end) {
        start = spaceAfter + 1;
        continue;
      }
    }
    start = nextStart;
  }

  return chunks;
}

/**
 * Türkçe eklemeli yapıyı (kök önekleri + karakter 3-gram + normalize kelimeler) yakalayan
 * deterministik yerel TF/hashing vektörü (L2-normalize, boyut = LOCAL_EMBED_DIMS).
 */
export function localEmbedText(text: string, dims = LOCAL_EMBED_DIMS): number[] {
  const vec = new Float64Array(dims);
  const lower = text.toLocaleLowerCase('tr-TR');
  const rawTokens = lower.match(/[\p{L}\p{N}]+/gu) ?? [];

  const addFeature = (feat: string, weight: number) => {
    const h = fnv1a(feat);
    const idx = h % dims;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (const raw of rawTokens) {
    if (raw.length < 2) continue;
    const folded = foldTurkish(raw);
    if (STOPWORDS.has(raw) || STOPWORDS.has(folded)) continue;

    // Tam kelime + Türkçe diakritiksiz karşılığı
    addFeature(`w:${raw}`, 2.0);
    if (folded !== raw) addFeature(`w:${folded}`, 1.6);

    // Türkçe eklemeli kök yakınsaması (4-6 karakterlik önekler)
    if (folded.length >= 5) addFeature(`p5:${folded.slice(0, 5)}`, 1.4);
    if (folded.length >= 4) addFeature(`p4:${folded.slice(0, 4)}`, 0.9);

    // Karakter 3-gramları (yazım varyantları ve bileşik kavramlar için)
    if (folded.length >= 4) {
      for (let i = 0; i <= folded.length - 3; i++) {
        addFeature(`g:${folded.slice(i, i + 3)}`, 0.35);
      }
    }
  }

  // L2 normalizasyonu
  let normSq = 0;
  for (let i = 0; i < dims; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  const out = new Array<number>(dims);
  for (let i = 0; i < dims; i++) {
    out[i] = norm > 0 ? Math.round((vec[i] / norm) * 1e6) / 1e6 : 0;
  }
  return out;
}

/**
 * İki sayısal vektör arasındaki kosinüs benzerliğini [-1, 1] aralığında hesaplar.
 * Farklı boyutlu veya sıfır normlu vektörlerde çökmeden 0 döner.
 */
export function cosineSimilarity(vecA: readonly number[], vecB: readonly number[]): number {
  if (vecA.length === 0 || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    magA += a * a;
    magB += b * b;
  }
  if (magA === 0 || magB === 0) return 0;
  const score = dot / (Math.sqrt(magA) * Math.sqrt(magB));
  return Number.isFinite(score) ? score : 0;
}

/**
 * Metni sayısal vektöre dönüştürür:
 * 1) GEMINI_API_KEY varsa Gemini text-embedding-004 (404 ise gemini-embedding-001)
 * 2) OPENAI_API_KEY varsa OpenAI text-embedding-3-small
 * 3) Anahtar yoksa veya ağ/API hatası olursa deterministik yerel TF/hash vektörüne (localEmbedText) düşer.
 */
export async function embedText(text: string, opts: EmbedOptions = {}): Promise<number[]> {
  const cleaned = text.trim();
  if (!cleaned) return new Array<number>(LOCAL_EMBED_DIMS).fill(0);
  if (opts.forceLocal) return localEmbedText(cleaned);

  const geminiKey = opts.geminiApiKey ?? process.env.GEMINI_API_KEY;
  const openaiKey = opts.openaiApiKey ?? process.env.OPENAI_API_KEY;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;

  if (geminiKey) {
    for (const model of ['text-embedding-004', 'gemini-embedding-001']) {
      try {
        const res = await fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
            body: JSON.stringify({
              model: `models/${model}`,
              content: { parts: [{ text: cleaned.slice(0, 8000) }] },
            }),
            signal: AbortSignal.timeout(timeoutMs),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as { embedding?: { values?: number[] } };
          const values = data.embedding?.values;
          if (Array.isArray(values) && values.length > 0 && values.every((v) => typeof v === 'number')) {
            return values;
          }
        }
        if (res.status !== 404) break;
      } catch {
        break;
      }
    }
  }

  if (openaiKey) {
    try {
      const res = await fetchImpl('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          input: cleaned.slice(0, 8000),
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const data = (await res.json()) as { data?: { embedding?: number[] }[] };
        const values = data.data?.[0]?.embedding;
        if (Array.isArray(values) && values.length > 0 && values.every((v) => typeof v === 'number')) {
          return values;
        }
      }
    } catch {
      // Yerel fallback'e düş
    }
  }

  return localEmbedText(cleaned);
}

/** Tek bir metin kaynağını parçalayıp senkron yerel vektörlerle knowledge_chunks tablosuna indeksler. */
export function indexDocumentSync(
  db: DB,
  params: {
    sourceName: string;
    category: KnowledgeCategory;
    text: string;
    replaceExisting?: boolean;
    maxChars?: number;
    overlap?: number;
  }
): number {
  const chunks = chunkText(params.text, params.maxChars ?? 600, params.overlap ?? 100);
  if (chunks.length === 0) return 0;

  if (params.replaceExisting) {
    db.prepare('DELETE FROM knowledge_chunks WHERE source_name = ? AND category = ?').run(
      params.sourceName,
      params.category
    );
  }

  const ins = db.prepare(
    'INSERT INTO knowledge_chunks (source_name, category, content, embedding_json) VALUES (?, ?, ?, ?)'
  );
  for (const chunk of chunks) {
    const vec = localEmbedText(chunk);
    ins.run(params.sourceName, params.category, chunk, JSON.stringify(vec));
  }
  return chunks.length;
}

/** Tek bir metin kaynağını parçalayıp embedding (API veya yerel fallback) ile knowledge_chunks tablosuna indeksler. */
export async function indexDocument(
  db: DB,
  params: {
    sourceName: string;
    category: KnowledgeCategory;
    text: string;
    replaceExisting?: boolean;
    maxChars?: number;
    overlap?: number;
  },
  embedOpts: EmbedOptions = {}
): Promise<number> {
  const chunks = chunkText(params.text, params.maxChars ?? 600, params.overlap ?? 100);
  if (chunks.length === 0) return 0;

  const vectors = await Promise.all(chunks.map((c) => embedText(c, embedOpts)));

  if (params.replaceExisting) {
    db.prepare('DELETE FROM knowledge_chunks WHERE source_name = ? AND category = ?').run(
      params.sourceName,
      params.category
    );
  }

  const ins = db.prepare(
    'INSERT INTO knowledge_chunks (source_name, category, content, embedding_json) VALUES (?, ?, ?, ?)'
  );
  for (let i = 0; i < chunks.length; i++) {
    ins.run(params.sourceName, params.category, chunks[i], JSON.stringify(vectors[i]));
  }
  return chunks.length;
}

/**
 * SQLite knowledge_chunks tablosunda kosinüs benzerliğiyle en alakalı topK parçayı döndürür.
 * Farklı boyutlu (API vs yerel) vektörler karışsa bile güvenli karşılaştırma yapar.
 */
export async function searchKnowledgeChunks(
  db: DB,
  query: string,
  topK = 4,
  categories?: KnowledgeCategory[],
  embedOpts: EmbedOptions = {}
): Promise<KnowledgeSearchHit[]> {
  const cleanedQuery = query.trim();
  if (!cleanedQuery) return [];

  const limit = Math.max(1, Math.min(20, Math.floor(topK || 4)));

  let rows: KnowledgeChunkRow[];
  if (categories && categories.length > 0) {
    const placeholders = categories.map(() => '?').join(',');
    rows = db
      .prepare(`SELECT id, source_name, category, content, embedding_json, created_at FROM knowledge_chunks WHERE category IN (${placeholders})`)
      .all(...categories) as unknown as KnowledgeChunkRow[];
  } else {
    rows = db
      .prepare('SELECT id, source_name, category, content, embedding_json, created_at FROM knowledge_chunks')
      .all() as unknown as KnowledgeChunkRow[];
  }

  if (rows.length === 0) return [];

  const parsedRows = rows.map((row) => {
    let vec: number[] | null = null;
    try {
      const parsed = JSON.parse(row.embedding_json);
      if (Array.isArray(parsed)) vec = parsed as number[];
    } catch {
      vec = null;
    }
    return { row, vec };
  });

  // Tüm kayıtlar yerel 256-boyutlu vektörse gereksiz dış embedding isteği atmadan anında yerel sorgu vektörü üret
  const hasNonLocalVec = parsedRows.some((r) => r.vec && r.vec.length !== LOCAL_EMBED_DIMS);
  const localQueryVec = localEmbedText(cleanedQuery);
  const queryVec = hasNonLocalVec ? await embedText(cleanedQuery, embedOpts) : localQueryVec;

  const scored: KnowledgeSearchHit[] = [];
  for (const { row, vec } of parsedRows) {
    let score = 0;
    if (vec && vec.length === queryVec.length) {
      score = cosineSimilarity(queryVec, vec);
    } else if (vec && vec.length === LOCAL_EMBED_DIMS) {
      score = cosineSimilarity(localQueryVec, vec);
    } else {
      score = cosineSimilarity(localQueryVec, localEmbedText(row.content));
    }

    scored.push({
      id: Number(row.id),
      source_name: row.source_name,
      category: row.category,
      content: row.content,
      score: Math.round(score * 10000) / 10000,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.id - b.id);
  return scored.slice(0, limit);
}

/** Arama sonuçlarını API yanıtında ve arayüzde gösterilecek kompakt özetlere çevirir. */
export function toRagSourceSummaries(hits: KnowledgeSearchHit[], maxSnippetChars = 220): RagSourceSummary[] {
  const seen = new Set<string>();
  const out: RagSourceSummary[] = [];
  for (const h of hits) {
    const key = `${h.source_name}::${h.content.slice(0, 80)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const trimmed = h.content.replace(/\s+/g, ' ').trim();
    const snippet = trimmed.length > maxSnippetChars ? `${trimmed.slice(0, maxSnippetChars - 1).trimEnd()}…` : trimmed;
    out.push({
      source_name: h.source_name,
      category: h.category,
      score: Math.round(h.score * 1000) / 1000,
      snippet,
    });
  }
  return out;
}
