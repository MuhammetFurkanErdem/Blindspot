// İstemci API katmanı — tüm /api uç noktaları için tipli sarmalayıcılar
import type { AnalyticsReport } from '../../shared/analysis.js';
import type { Confidence, Item, Misconception, Objective, OptionLabel, ResponseRecord, Ticket } from '../../shared/types.js';
import type { SuggestKind, SuggestResult } from '../../server/ai.js';
import type { GenerateObjectiveResult, ObjectiveDraft } from '../../server/objectiveGenerator.js';
import type { ScanSheetResult } from '../../server/sheetScanner.js';

export interface ObjectiveSummary extends Objective {
  misconceptionCount: number;
  diagnosticCount: number;
  transferCount: number;
}

export interface TicketListItem extends Ticket {
  objectiveTitle: string;
  enteredStudents: number;
}

export interface TicketDetail {
  ticket: Ticket;
  objective: Objective;
  items: Item[];
  misconceptions: Misconception[];
  responses: ResponseRecord[];
}

export interface TicketAnalytics extends AnalyticsReport {
  ticket: Ticket;
  objective: Objective;
}

export interface RetestPayload {
  ticket: Ticket;
  objective: Objective;
  ticketId: number;
  itemIds: string[];
  targetMisconceptionIds: string[];
  createdAt: string;
  scheduledFor: string;
  reason: 'oncelik' | 'pekistirme';
  items: Item[];
  targetMisconceptions: Misconception[];
}

export interface ResponseUpsertInput {
  studentNo: number;
  itemId: string;
  option: OptionLabel | null;
  confidence: Confidence | null;
}

async function req<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs, ...rest } = init ?? {};
  const signal =
    rest.signal ?? (timeoutMs && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined);
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(rest.headers ?? {}) },
    ...rest,
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error ?? `İstek başarısız (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  listObjectives: () => req<ObjectiveSummary[]>('/api/objectives'),
  deleteObjective: (id: string) =>
    req<{ ok: boolean; deletedId: string; deletedTickets: number }>(`/api/objectives/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getDemoClass: (objectiveId: string) =>
    req<{ studentCount: number; responses: ResponseRecord[] }>(`/api/objectives/${encodeURIComponent(objectiveId)}/demo-class`),
  listTickets: () => req<TicketListItem[]>('/api/tickets'),
  createTicket: (body: { objectiveId: string; classLabel: string; studentCount: number }) =>
    req<Ticket>('/api/tickets', { method: 'POST', body: JSON.stringify(body) }),
  deleteTicket: (id: number) => req<{ ok: boolean; deletedId: number }>(`/api/tickets/${id}`, { method: 'DELETE' }),
  getTicket: (id: number) => req<TicketDetail>(`/api/tickets/${id}`),
  saveResponses: (id: number, responses: ResponseUpsertInput[], replace = false) =>
    req<{ saved: number; deleted: number; total: number }>(`/api/tickets/${id}/responses`, {
      method: 'POST',
      body: JSON.stringify({ responses, replace }),
    }),
  getAnalytics: (id: number) => req<TicketAnalytics>(`/api/tickets/${id}/analytics`),
  getRetest: (id: number) => req<RetestPayload>(`/api/tickets/${id}/retest`),
  suggestAi: (body: { ticketId: number; misconceptionId: string; kind: SuggestKind }) =>
    req<SuggestResult>('/api/ai/suggest', { method: 'POST', body: JSON.stringify(body) }),
  scanSheet: (body: {
    imageBase64: string;
    mimeType?: string;
    itemCount: number;
    studentCount?: number;
  }) =>
    req<ScanSheetResult>('/api/ai/scan-sheet', {
      method: 'POST',
      body: JSON.stringify(body),
      timeoutMs: 30000,
    }),
  extractText: (body: { filename: string; contentBase64: string }) =>
    req<{ text: string; chars: number; indexedChunks?: number }>('/api/ai/extract-text', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  generateObjective: (body: {
    subject: string;
    grade: number;
    code?: string;
    objective_text?: string;
    pdf_base64?: string;
    pdf_filename?: string;
    attachment_base64?: string;
    attachment_mime_type?: string;
    attachment_filename?: string;
    question_count?: number;
    retest_count?: number;
    maarif_mode?: boolean;
    force_refresh?: boolean;
  }) =>
    req<GenerateObjectiveResult>('/api/ai/generate-objective', {
      method: 'POST',
      body: JSON.stringify(body),
      timeoutMs: 65000,
    }),
  confirmObjective: (body: { draft: ObjectiveDraft; classLabel?: string; studentCount?: number }) =>
    req<{
      objectiveId: string;
      objective: Objective;
      misconceptionIds: string[];
      diagnosticCount: number;
      transferCount: number;
      ticket: Ticket | null;
    }>('/api/objectives/confirm', { method: 'POST', body: JSON.stringify(body) }),
  updateAnswerKey: (
    objectiveId: string,
    updates: { itemId: string; correctOptionLabel: OptionLabel }[]
  ) =>
    req<{ ok: boolean; objectiveId: string; updatedCount: number; items: Item[] }>(
      `/api/objectives/${encodeURIComponent(objectiveId)}/answer-key`,
      { method: 'PUT', body: JSON.stringify({ updates }) }
    ),
};
