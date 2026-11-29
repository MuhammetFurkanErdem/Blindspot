import { describe, it, expect } from 'vitest';
import { normalizeScanPayload, scanSheetWithAi } from '../server/sheetScanner.js';

describe('normalizeScanPayload — katı optik okuma doğrulaması', () => {
  it('geçerli model çıktısını eksiksiz ve sıralı normalize eder', () => {
    const res = normalizeScanPayload(
      {
        sheetDetected: true,
        studentNo: 14,
        studentNoUncertain: false,
        answers: [
          { question: 2, option: 'b', confidence: 2, uncertain: false },
          { question: 1, option: 'A', confidence: 3, uncertain: false },
          { question: 3, option: 'D', confidence: null, uncertain: false },
        ],
        warnings: [],
      },
      4,
      30
    );

    expect(res.sheetDetected).toBe(true);
    expect(res.studentNo).toBe(14);
    expect(res.studentNoUncertain).toBe(false);
    expect(res.answers).toHaveLength(4);
    expect(res.answers[0]).toEqual({ question: 1, option: 'A', confidence: 3, uncertain: false });
    expect(res.answers[1]).toEqual({ question: 2, option: 'B', confidence: 2, uncertain: false });
    // Şık var ama güven boşsa uncertain=true olmalı
    expect(res.answers[2]).toEqual({ question: 3, option: 'D', confidence: null, uncertain: true });
    expect(res.answers[3]).toEqual({ question: 4, option: null, confidence: null, uncertain: false });
  });

  it('sınıf mevcudu dışındaki yoklama numarasını null yapıp uyarı ekler', () => {
    const res = normalizeScanPayload({ sheetDetected: true, studentNo: 55, answers: [] }, 6, 30);
    expect(res.studentNo).toBeNull();
    expect(res.studentNoUncertain).toBe(true);
    expect(res.warnings.some((w) => w.includes('sınıf mevcudu'))).toBe(true);
  });

  it('sheetDetected=false veya bozuk yükte çökmeden uyarı döner', () => {
    const r1 = normalizeScanPayload({ sheetDetected: false, studentNo: null, answers: [] }, 6, 30);
    expect(r1.sheetDetected).toBe(false);
    expect(r1.warnings.length).toBeGreaterThanOrEqual(1);

    const r2 = normalizeScanPayload('bozuk', 6, 30);
    expect(r2.sheetDetected).toBe(false);
    expect(r2.answers).toHaveLength(6);
  });
});

describe('scanSheetWithAi — Gemini Vision + OpenAI yedek', () => {
  const samplePayload = {
    sheetDetected: true,
    studentNo: 7,
    studentNoUncertain: false,
    answers: [
      { question: 1, option: 'A', confidence: 3, uncertain: false },
      { question: 2, option: 'C', confidence: 1, uncertain: false },
      { question: 3, option: 'B', confidence: 2, uncertain: false },
    ],
    warnings: [],
  };

  it('API anahtarı yoksa çökmeden source=error döner', async () => {
    const res = await scanSheetWithAi(
      { imageBase64: '/9j/4AAQ', itemCount: 3, studentCount: 30 },
      { geminiApiKey: '', openaiApiKey: '' }
    );
    expect(res.source).toBe('error');
    expect(res.error).toMatch(/API_KEY/);
  });

  it('Gemini Vision inlineData gönderir ve geçerli JSON okur', async () => {
    let capturedBody = '';
    const mockFetch = (async (_url: unknown, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(samplePayload) }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await scanSheetWithAi(
      { imageBase64: '/9j/4AAQ', mimeType: 'image/jpeg', itemCount: 3, studentCount: 30 },
      { geminiApiKey: 'test-key', openaiApiKey: '', fetchImpl: mockFetch }
    );

    expect(res.source).toBe('ai');
    expect(res.provider).toBe('gemini');
    expect(res.studentNo).toBe(7);
    expect(res.answers.map((a) => `${a.option}${a.confidence}`)).toEqual(['A3', 'C1', 'B2']);

    const parsed = JSON.parse(capturedBody);
    expect(parsed.contents[0].parts[0]).toEqual({
      inlineData: { mimeType: 'image/jpeg', data: '/9j/4AAQ' },
    });
    expect(parsed.generationConfig.temperature).toBe(0);
    const promptText = String(parsed.contents[0].parts[1].text);
    expect(promptText).toContain('GÜVEN (1, 2, 3)');
    expect(promptText).toContain('S1–S3 sol blokta, S4–S6 sağ bloktadır');
    expect(promptText).toContain('en koyu doldurulmuş');
  });

  it('ilk Gemini modeli 503 verirse sıradaki yedek modele geçer', async () => {
    const urls: string[] = [];
    const mockFetch = (async (url: unknown) => {
      const u = String(url);
      urls.push(u);
      if (u.includes('gemini-flash-lite-latest')) {
        return new Response('overloaded', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(samplePayload) }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await scanSheetWithAi(
      { imageBase64: '/9j/4AAQ', itemCount: 3, studentCount: 30 },
      { geminiApiKey: 'test-key', openaiApiKey: '', fetchImpl: mockFetch }
    );

    expect(res.source).toBe('ai');
    expect(res.model).toBe('gemini-3.5-flash-lite');
    expect(urls).toHaveLength(2);
  });

  it('Gemini anahtarı yokken OpenAI Vision yedeğini kullanır', async () => {
    const mockFetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(samplePayload) } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const res = await scanSheetWithAi(
      { imageBase64: '/9j/4AAQ', itemCount: 3, studentCount: 30 },
      { geminiApiKey: '', openaiApiKey: 'oa-key', fetchImpl: mockFetch }
    );

    expect(res.source).toBe('ai');
    expect(res.provider).toBe('openai');
    expect(res.studentNo).toBe(7);
  });
});
