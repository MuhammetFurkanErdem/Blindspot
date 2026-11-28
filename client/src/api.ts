// İstemci API katmanı — tüm /api uç noktaları için tipli sarmalayıcılar
import type { AnalyticsReport } from '../../shared/analysis.js';
import type { Confidence, Item, Misconception, Objective, OptionLabel, ResponseRecord, Ticket } from '../../shared/types.js';
import type { SuggestKind, SuggestResult } from '../../server/ai.js';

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

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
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
  getDemoClass: (objectiveId: string) =>
    req<{ studentCount: number; responses: ResponseRecord[] }>(`/api/objectives/${encodeURIComponent(objectiveId)}/demo-class`),
  listTickets: () => req<TicketListItem[]>('/api/tickets'),
  createTicket: (body: { objectiveId: string; classLabel: string; studentCount: number }) =>
    req<Ticket>('/api/tickets', { method: 'POST', body: JSON.stringify(body) }),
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
};
