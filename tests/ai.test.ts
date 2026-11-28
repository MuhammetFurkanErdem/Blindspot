import { describe, it, expect } from 'vitest';
import { parseDraft, suggest } from '../server/ai.js';
import { MISCONCEPTIONS, OBJECTIVE } from '../server/seed/fractions.js';

const m1 = MISCONCEPTIONS[0];

describe('AI yardımcı katmanı (fallback ve doğrulama)', () => {
  it('API anahtarı yokken çökmeden fallback etkinlik taslağı döner', async () => {
    const res = await suggest({ kind: 'activity', objective: OBJECTIVE, misconception: m1 }, { apiKey: '' });
    expect(res.source).toBe('fallback');
    expect(res.status).toBe('taslak');
    expect(res.draft.steps?.length).toBeGreaterThanOrEqual(3);
    expect(res.fallbackReason).toMatch(/GEMINI_API_KEY/);
  });

  it('API anahtarı yokken ek soru fallback taslağı döner', async () => {
    const res = await suggest({ kind: 'question', objective: OBJECTIVE, misconception: m1 }, { apiKey: '' });
    expect(res.source).toBe('fallback');
    expect(res.draft.options).toHaveLength(4);
    expect(res.draft.options?.filter((o) => o.isCorrect)).toHaveLength(1);
  });

  it('HTTP hata yanıtında fallback döner', async () => {
    const fakeFetch = (async () => new Response('rate limit', { status: 429 })) as typeof fetch;
    const res = await suggest(
      { kind: 'activity', objective: OBJECTIVE, misconception: m1 },
      { apiKey: 'test-key', fetchImpl: fakeFetch }
    );
    expect(res.source).toBe('fallback');
    expect(res.fallbackReason).toMatch(/429/);
  });

  it('ağ hatasında fallback döner', async () => {
    const fakeFetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;
    const res = await suggest(
      { kind: 'question', objective: OBJECTIVE, misconception: m1 },
      { apiKey: 'test-key', fetchImpl: fakeFetch }
    );
    expect(res.source).toBe('fallback');
    expect(res.fallbackReason).toMatch(/ulaşılamadı/);
  });

  it('geçerli AI JSON yanıtını ayrıştırıp source=ai döner', async () => {
    const payload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  title: 'Şerit Yarışı',
                  minutes: 5,
                  steps: ['(2 dk) İki şeridi katla', '(3 dk) Karşılaştır'],
                }),
              },
            ],
          },
        },
      ],
    };
    const fakeFetch = (async () =>
      new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;

    const res = await suggest(
      { kind: 'activity', objective: OBJECTIVE, misconception: m1 },
      { apiKey: 'test-key', fetchImpl: fakeFetch }
    );
    expect(res.source).toBe('ai');
    expect(res.draft.title).toBe('Şerit Yarışı');
    expect(res.draft.steps).toHaveLength(2);
  });

  it('parseDraft geçersiz şemayı reddeder (ör. 2 doğru şıklı soru)', () => {
    expect(parseDraft('activity', 'not-json')).toBeNull();
    expect(
      parseDraft(
        'question',
        JSON.stringify({
          title: 'Bozuk',
          stem: 'Soru',
          options: [
            { label: 'A', text: '1', isCorrect: true },
            { label: 'B', text: '2', isCorrect: true },
            { label: 'C', text: '3', isCorrect: false },
            { label: 'D', text: '4', isCorrect: false },
          ],
        })
      )
    ).toBeNull();
  });
});
