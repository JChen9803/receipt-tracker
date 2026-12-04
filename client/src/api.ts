/** Typed wrappers around the JSON API in server/app.ts. */
import type {
  ApiError, AskResult, ParserStatus, Receipt, ReceiptCounts, ReceiptQuery, ReceiptUpdate, SummaryGroup, SummaryRow, UploadResult,
} from "../../shared/types.ts";

export class ApiRequestError extends Error {
  constructor(readonly status: number, readonly body: ApiError) {
    super(body.error);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({ error: `Request failed (${res.status}).` }));
  if (!res.ok) throw new ApiRequestError(res.status, body as ApiError);
  return body as T;
}

interface DateRange { start?: string; end?: string }

function query(params: Record<string, string | number | null | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") qs.set(k, String(v));
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export const api = {
  listReceipts: (filters: ReceiptQuery = {}) => request<Receipt[]>(`/api/receipts${query({ ...filters })}`),
  status: () => request<ParserStatus>("/api/status"),
  counts: () => request<ReceiptCounts>("/api/receipts/count"),
  getReceipt: (id: number) => request<Receipt>(`/api/receipts/${id}`),
  summary: (group: SummaryGroup, range: DateRange = {}) =>
    request<SummaryRow[]>(`/api/summary${query({ group, ...range })}`),
  upload: (file: File) => {
    const form = new FormData();
    form.append("receipt", file);
    return request<UploadResult>("/api/receipts", { method: "POST", body: form });
  },
  update: (id: number, body: ReceiptUpdate) =>
    request<Receipt>(`/api/receipts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  ask: (question: string) =>
    request<AskResult>("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
    }),
  remove: (id: number) => request<void>(`/api/receipts/${id}`, { method: "DELETE" }),
};

