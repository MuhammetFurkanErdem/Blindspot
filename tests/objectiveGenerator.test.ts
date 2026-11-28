import { describe, it, expect } from 'vitest';
import { deflateRawSync, deflateSync } from 'node:zlib';
import {
  extractTextFromUpload,
  FALLBACK_PRESSURE_DRAFT,
  FALLBACK_RATIO_DRAFT,
  generateObjectiveDraft,
  validateObjectiveDraft,
} from '../server/objectiveGenerator.js';

describe('validateObjectiveDraft — katı şema doğrulaması', () => {
  it('hazır fallback taslaklarının ikisi de şemadan geçer', () => {
    expect(validateObjectiveDraft(FALLBACK_PRESSURE_DRAFT).ok).toBe(true);
    expect(validateObjectiveDraft(FALLBACK_RATIO_DRAFT).ok).toBe(true);
  });

  it('2 doğru şıklı soruyu reddeder', () => {
    const broken = structuredClone(FALLBACK_PRESSURE_DRAFT);
    broken.diagnosticItems[0].options[0].isCorrect = true;
    broken.diagnosticItems[0].options[0].misconceptionCode = null;
    const res = validateObjectiveDraft(broken);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.some((e) => e.message.includes('tam 1 doğru'))).toBe(true);
  });

  it('yanlış şıkta geçersiz veya boş yanılgı kodunu reddeder', () => {
    const broken = structuredClone(FALLBACK_PRESSURE_DRAFT);
    broken.diagnosticItems[0].options[0].misconceptionCode = 'M9';
    const res = validateObjectiveDraft(broken);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.some((e) => e.field.includes('misconceptionCode'))).toBe(true);
  });

  it('doğru şıkta yanılgı kodu bulunmasını reddeder', () => {
    const broken = structuredClone(FALLBACK_PRESSURE_DRAFT);
    broken.diagnosticItems[0].options[1].misconceptionCode = 'M1';
    const res = validateObjectiveDraft(broken);
    expect(res.ok).toBe(false);
  });
});

describe('generateObjectiveDraft — LLM ve güvenli fallback', () => {
  const input = {
    subject: 'Fen Bilimleri',
    grade: 8,
    code: 'F.8.3.1',
    objectiveText: 'Katı ve sıvı basıncını etkileyen değişkenleri analiz eder.',
  };

  it('API anahtarı yokken Fen Basınç fallback döner', async () => {
    const res = await generateObjectiveDraft(input, { geminiApiKey: '', openaiApiKey: '' });
    expect(res.source).toBe('fallback');
    expect(res.draft.title).toMatch(/Basınc/);
    expect(res.draft.diagnosticItems).toHaveLength(6);
    expect(res.draft.transferItems).toHaveLength(3);
  });

  it('oran/orantı metninde Matematik Oran-Orantı fallback seçer', async () => {
    const res = await generateObjectiveDraft(
      { subject: 'Matematik', grade: 7, objectiveText: 'Doğru ve ters orantıyı ayırt eder.' },
      { geminiApiKey: '', openaiApiKey: '' }
    );
    expect(res.source).toBe('fallback');
    expect(res.draft.title).toMatch(/Oran/);
  });

  it('HTTP hata veya ağ hatasında çökmeden fallback döner', async () => {
    const failFetch = (async () => new Response('err', { status: 503 })) as typeof fetch;
    const r1 = await generateObjectiveDraft(input, { geminiApiKey: 'k', openaiApiKey: '', fetchImpl: failFetch });
    expect(r1.source).toBe('fallback');
    expect(r1.fallbackReason).toMatch(/503/);

    const errFetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    const r2 = await generateObjectiveDraft(input, { geminiApiKey: '', openaiApiKey: 'k', fetchImpl: errFetch });
    expect(r2.source).toBe('fallback');
    expect(r2.fallbackReason).toMatch(/ulaşılamadı/);
  });

  it('geçerli Gemini JSON yanıtında source=ai döner', async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(FALLBACK_PRESSURE_DRAFT) }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const res = await generateObjectiveDraft(input, { geminiApiKey: 'k', openaiApiKey: '', fetchImpl: fakeFetch });
    expect(res.source).toBe('ai');
    expect(res.provider).toBe('gemini');
    expect(res.draft.misconceptions).toHaveLength(3);
  });

  it('geçerli OpenAI JSON yanıtında source=ai ve provider=openai döner', async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(FALLBACK_RATIO_DRAFT) } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const res = await generateObjectiveDraft(input, { geminiApiKey: '', openaiApiKey: 'k', fetchImpl: fakeFetch });
    expect(res.source).toBe('ai');
    expect(res.provider).toBe('openai');
  });

  it('ilk Gemini modeli 503 verirse otomatik olarak yedek modele geçer ve başarır', async () => {
    const calledUrls: string[] = [];
    const fakeFetch = (async (url: unknown) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes('gemini-flash-lite-latest')) {
        return new Response('high demand', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(FALLBACK_PRESSURE_DRAFT) }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await generateObjectiveDraft(input, { geminiApiKey: 'k', openaiApiKey: '', fetchImpl: fakeFetch });
    expect(res.source).toBe('ai');
    expect(res.model).toBe('gemini-3.5-flash-lite');
    expect(calledUrls).toHaveLength(2);
  });

  it('pdfBase64 verildiğinde Gemini ye ham PDF inlineData olarak gönderilir', async () => {
    let capturedBody = '';
    const fakeFetch = (async (_url: unknown, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(FALLBACK_PRESSURE_DRAFT) }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await generateObjectiveDraft(
      { subject: 'Fen Bilimleri', grade: 8, pdfBase64: 'JVBERi0xLjQ=', pdfFilename: 'kazanim.pdf' },
      { geminiApiKey: 'k', openaiApiKey: '', fetchImpl: fakeFetch }
    );
    expect(res.source).toBe('ai');
    const parsed = JSON.parse(capturedBody);
    expect(parsed.contents[0].parts[0]).toEqual({
      inlineData: { mimeType: 'application/pdf', data: 'JVBERi0xLjQ=' },
    });
  });
  it('fotoğraf (image/png) eki verildiğinde Gemini ye inlineData olarak gönderilir', async () => {
    let capturedBody = '';
    const fakeFetch = (async (_url: unknown, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(FALLBACK_PRESSURE_DRAFT) }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const res = await generateObjectiveDraft(
      {
        subject: 'Fen Bilimleri',
        grade: 8,
        attachmentBase64: 'iVBORw0KGgo=',
        attachmentMimeType: 'image/png',
        attachmentFilename: 'tahta.png',
      },
      { geminiApiKey: 'k', openaiApiKey: '', fetchImpl: fakeFetch }
    );
    expect(res.source).toBe('ai');
    const parsed = JSON.parse(capturedBody);
    expect(parsed.contents[0].parts[0]).toEqual({
      inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
    });
  });
});

/** Minimal geçerli ZIP (DOCX) oluşturur: word/document.xml */
function makeMinimalDocx(xml: string): Buffer {
  const nameBuf = Buffer.from('word/document.xml', 'utf8');
  const rawBuf = Buffer.from(xml, 'utf8');
  const compBuf = deflateRawSync(rawBuf);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0); // PK\x03\x04
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(8, 8); // deflate
  header.writeUInt32LE(compBuf.length, 18);
  header.writeUInt32LE(rawBuf.length, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  return Buffer.concat([header, nameBuf, compBuf]);
}

describe('extractTextFromUpload — TXT, DOCX ve PDF metin çıkarıcı', () => {
  it('.txt dosyasını UTF-8 olarak okur', () => {
    const b64 = Buffer.from('F.8.3.1 Katı basıncı kazanımı', 'utf8').toString('base64');
    expect(extractTextFromUpload('kazanim.txt', b64)).toBe('F.8.3.1 Katı basıncı kazanımı');
  });

  it('.docx (Word) belgesinden Türkçe paragraf metnini çıkarır', () => {
    const xml =
      '<w:document><w:body><w:p><w:r><w:t>F.8.3.1 Katı basıncı &amp; yüzey alanı</w:t></w:r></w:p><w:p><w:r><w:t>Sıvı basıncı derinliğe bağlıdır.</w:t></w:r></w:p></w:body></w:document>';
    const docx = makeMinimalDocx(xml);
    const text = extractTextFromUpload('kazanim.docx', docx.toString('base64'));
    expect(text).toContain('Katı basıncı & yüzey alanı');
    expect(text).toContain('Sıvı basıncı derinliğe bağlıdır.');
  });

  it('FlateDecode sıkıştırılmış basit PDF akışından metin çıkarır', () => {
    const compressed = deflateSync(Buffer.from('BT (Kati basinci yuzey alani ile ters orantilidir) Tj ET', 'latin1'));
    const pdfBuf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', 'latin1'),
      compressed,
      Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1'),
    ]);
    const text = extractTextFromUpload('meb.pdf', pdfBuf.toString('base64'));
    expect(text).toContain('Kati basinci yuzey alani ile ters orantilidir');
  });

  it('desteklenmeyen uzantıyı reddeder', () => {
    expect(() => extractTextFromUpload('dosya.exe', Buffer.from('x').toString('base64'))).toThrow(/desteklenir/);
  });
});
