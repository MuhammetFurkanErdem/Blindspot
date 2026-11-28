import { describe, it, expect, beforeEach } from 'vitest';
import { openDb, type DB } from '../server/db.js';
import {
  chunkText,
  cosineSimilarity,
  embedText,
  indexDocument,
  LOCAL_EMBED_DIMS,
  localEmbedText,
  searchKnowledgeChunks,
} from '../server/rag.js';
import { seedKnowledgeBase, seedKnowledgeBaseSync } from '../server/seed/knowledge.js';
import {
  FALLBACK_PRESSURE_DRAFT,
  generateObjectiveDraft,
  SEARCH_CURRICULUM_TOOL_SCHEMA,
} from '../server/objectiveGenerator.js';

describe('chunkText ve cosineSimilarity — metin parçalama ve vektör matematiği', () => {
  it('boş metinde boş dizi, kısa metinde tek parça döner', () => {
    expect(chunkText('   \n\t  ')).toEqual([]);
    expect(chunkText('Kısa kazanım metni.', 600, 100)).toEqual(['Kısa kazanım metni.']);
  });

  it('uzun metni örtüşmeli ve anlamlı sınırlardan parçalara böler', () => {
    const paragraphs = Array.from(
      { length: 8 },
      (_, i) =>
        `Paragraf ${i + 1}: Türkiye Yüzyılı Maarif Modeli kapsamında öğrenciler günlük hayat senaryoları üzerinden kavramsal muhakeme yaparlar.`
    ).join('\n\n');

    const chunks = chunkText(paragraphs, 280, 60);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const ch of chunks) {
      expect(ch.length).toBeGreaterThan(20);
      expect(ch.length).toBeLessThanOrEqual(280);
    }
    // Ardışık parçalarda örtüşme veya ardışıklık olmalı, veri kaybı olmamalı
    expect(chunks[0]).toContain('Paragraf 1');
    expect(chunks[chunks.length - 1]).toContain('Paragraf 8');
  });

  it('cosineSimilarity matematiksel özellikleri doğru hesaplar', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 6);
    expect(cosineSimilarity([1, 2, 3], [-1, -2, -3])).toBeCloseTo(-1, 6);
    expect(cosineSimilarity([2, 4], [1, 2])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([3, 4], [4, 3])).toBeCloseTo(24 / 25, 6);
    // Güvenli kenar durumları: farklı boyut veya sıfır vektör
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 2])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it('embedText API anahtarı yokken veya ağ hatasında deterministik yerel vektöre düşer', async () => {
    const v1 = await embedText('Katı basıncı yüzey alanı ile ters orantılıdır.', {
      geminiApiKey: '',
      openaiApiKey: '',
    });
    const v2 = await embedText('Katı basıncı yüzey alanı ile ters orantılıdır.', {
      geminiApiKey: 'bad',
      openaiApiKey: '',
      fetchImpl: (async () => {
        throw new Error('network down');
      }) as typeof fetch,
    });
    expect(v1).toHaveLength(LOCAL_EMBED_DIMS);
    expect(v1).toEqual(v2);
    expect(cosineSimilarity(v1, localEmbedText('Katı basıncı ve temas yüzeyi'))).toBeGreaterThan(0.35);
  });

  it('embedText geçerli Gemini embedding API yanıtını kullanır', async () => {
    const mockFetch = (async () =>
      new Response(JSON.stringify({ embedding: { values: [0.6, 0.8] } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const vec = await embedText('test metni', { geminiApiKey: 'key', openaiApiKey: '', fetchImpl: mockFetch });
    expect(vec).toEqual([0.6, 0.8]);
  });
});

describe('knowledge_chunks seed ve searchKnowledgeChunks — anlamsal arama', () => {
  let db: DB;
  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('seedKnowledgeBase temel 2 referansı indeksler ve idempotenttir', async () => {
    const r1 = await seedKnowledgeBase(db, { forceLocal: true });
    expect(r1.seeded).toBe(true);
    expect(r1.chunks).toBeGreaterThanOrEqual(4);

    const r2 = await seedKnowledgeBase(db, { forceLocal: true });
    expect(r2.seeded).toBe(false);
    expect(r2.chunks).toBe(0);

    const categories = (
      db.prepare('SELECT DISTINCT category FROM knowledge_chunks').all() as { category: string }[]
    ).map((r) => r.category);
    expect(categories).toEqual(expect.arrayContaining(['maarif_guide', 'misconception_bank']));
  });

  it('anlamsal arama ilgili konuyu ve kategoriyi en üst sırada döndürür', async () => {
    seedKnowledgeBaseSync(db);

    const pressureHits = await searchKnowledgeChunks(
      db,
      'katı basıncı yüzey alanı sıvı basıncı kabın şekli',
      3,
      undefined,
      { forceLocal: true }
    );
    expect(pressureHits).toHaveLength(3);
    expect(pressureHits[0].category).toBe('misconception_bank');
    expect(pressureHits[0].content.toLocaleLowerCase('tr-TR')).toContain('basınc');
    expect(pressureHits[0].score).toBeGreaterThan(0.2);

    const maarifOnly = await searchKnowledgeChunks(
      db,
      'bağlam temelli soru kurgusu alan becerisi çeldirici',
      2,
      ['maarif_guide'],
      { forceLocal: true }
    );
    expect(maarifOnly.length).toBeGreaterThanOrEqual(1);
    expect(maarifOnly.every((h) => h.category === 'maarif_guide')).toBe(true);
  });

  it('yüklenen öğretmen belgesi (uploaded_doc) indekslenir ve aramada en üstte çıkar', async () => {
    seedKnowledgeBaseSync(db);
    const inserted = await indexDocument(
      db,
      {
        sourceName: 'fotosentez-notlari.txt',
        category: 'uploaded_doc',
        text: 'Fotosentez sırasında bitkiler klorofil yardımıyla güneş ışığını kullanarak karbondioksit ve sudan glikoz ve oksijen üretir. Yaygın yanılgı: bitkilerin yalnızca geceleri solunum yaptığını sanmak.',
        replaceExisting: true,
      },
      { forceLocal: true }
    );
    expect(inserted).toBe(1);

    const hits = await searchKnowledgeChunks(db, 'fotosentez klorofil glikoz oksijen solunum', 3, undefined, {
      forceLocal: true,
    });
    expect(hits[0].source_name).toBe('fotosentez-notlari.txt');
    expect(hits[0].category).toBe('uploaded_doc');
    expect(hits[0].score).toBeGreaterThan(0.35);
  });
});

describe('search_curriculum_context JSON Tool + Güvenlik Ağı uçtan uca akışı', () => {
  let db: DB;
  beforeEach(() => {
    db = openDb(':memory:');
    seedKnowledgeBaseSync(db);
  });

  const input = {
    subject: 'Fen Bilimleri',
    grade: 8,
    code: 'F.8.3.1',
    objectiveText: 'Katı ve sıvı basıncını etkileyen değişkenleri analiz eder.',
    maarifMode: true,
  };

  it('Gemini: model search_curriculum_context aracını çağırır, backend sonuçları iletir ve rag_sources döner', async () => {
    const requests: Record<string, unknown>[] = [];
    const mockFetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      requests.push(body);

      if (requests.length === 1) {
        // 1. Tur: Model functionCall ile RAG aracı çağırır
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        name: SEARCH_CURRICULUM_TOOL_SCHEMA.name,
                        args: { query: 'katı ve sıvı basıncı kavram yanılgıları Maarif alan becerisi', top_k: 3 },
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // 2. Tur: Model tool_response içindeki bağlama göre Structured JSON döner
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: JSON.stringify(FALLBACK_PRESSURE_DRAFT) }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await generateObjectiveDraft(input, {
      geminiApiKey: 'test-key',
      openaiApiKey: '',
      fetchImpl: mockFetch,
      db,
    });

    expect(res.source).toBe('ai');
    expect(res.provider).toBe('gemini');
    expect(requests).toHaveLength(2);

    // 1. turda tool şeması doğru tanımlanmış olmalı
    const turn1Tools = requests[0].tools as { functionDeclarations: { name: string }[] }[];
    expect(turn1Tools[0].functionDeclarations[0].name).toBe('search_curriculum_context');

    // 2. turda backend functionResponse ile RAG parçalarını modele geri vermiş olmalı
    const turn2Contents = requests[1].contents as { role: string; parts: { functionResponse?: { name: string; response: { results: unknown[] } } }[] }[];
    const fnResp = turn2Contents[2].parts[0].functionResponse;
    expect(fnResp?.name).toBe('search_curriculum_context');
    expect(fnResp?.response.results.length).toBe(3);

    // Yanıtta rag_sources özetleri dönmeli
    expect(res.rag_sources).toBeDefined();
    expect(res.rag_sources!.length).toBeGreaterThanOrEqual(1);
    expect(res.rag_sources![0]).toMatchObject({
      source_name: expect.any(String),
      category: expect.any(String),
      score: expect.any(Number),
      snippet: expect.any(String),
    });
  });

  it('OpenAI: model search_curriculum_context tool_calls döner, backend tool cevabıyla final JSON alır', async () => {
    const requests: Record<string, unknown>[] = [];
    const mockFetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      requests.push(body);

      if (requests.length === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_rag_1',
                      type: 'function',
                      function: {
                        name: 'search_curriculum_context',
                        arguments: JSON.stringify({ query: 'katı basıncı yüzey alanı', top_k: 2 }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: JSON.stringify(FALLBACK_PRESSURE_DRAFT) } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await generateObjectiveDraft(input, {
      geminiApiKey: '',
      openaiApiKey: 'test-openai',
      fetchImpl: mockFetch,
      db,
    });

    expect(res.source).toBe('ai');
    expect(res.provider).toBe('openai');
    expect(requests).toHaveLength(2);
    const turn2Msgs = requests[1].messages as { role: string; tool_call_id?: string }[];
    expect(turn2Msgs.some((m) => m.role === 'tool' && m.tool_call_id === 'call_rag_1')).toBe(true);
    expect(res.rag_sources?.length).toBeGreaterThanOrEqual(1);
  });

  it('güvenlik ağı: uç nokta tool calling desteklemiyorsa (HTTP 400) RAG bağlamını prompta enjekte edip JSON üretir', async () => {
    const requests: Record<string, unknown>[] = [];
    const mockFetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      requests.push(body);

      if (requests.length === 1) {
        return new Response('Function calling is not supported', { status: 400 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: JSON.stringify(FALLBACK_PRESSURE_DRAFT) }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await generateObjectiveDraft(input, {
      geminiApiKey: 'test-key',
      openaiApiKey: '',
      fetchImpl: mockFetch,
      db,
    });

    expect(res.source).toBe('ai');
    expect(requests).toHaveLength(2);
    // 2. istekte tools olmadan prompt içine RAG bağlamı enjekte edilmiş olmalı
    expect(requests[1].tools).toBeUndefined();
    const safetyContents = requests[1].contents as { parts: { text?: string }[] }[];
    expect(safetyContents[0].parts[0].text).toContain('Referans Bilgi Tabanı (RAG Bağlamı');
    expect(res.rag_sources?.length).toBeGreaterThanOrEqual(1);
  });
});
