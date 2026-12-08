/** Typed wrappers around the JSON API in server/app.ts. */
import type {
  ApiError, AskResult, AuthState, Credentials, ManualReceipt, NewUser, ParserStatus, PasswordChange, Receipt, ReceiptCounts, ReceiptQuery, ReceiptUpdate,
  SummaryGroup, SummaryRow, UploadResult, User,
} from "../../shared/types.ts";

export class ApiRequestError extends Error {
  constructor(readonly status: number, readonly body: ApiError) {
    super(body.error);
  }
}

let onSignedOut = () => {};

/** Called when a request finds the session has ended (signed out elsewhere, or expired), so the app can show the sign-in page. */
export function whenSignedOut(handler: () => void): void {
  onSignedOut = handler;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (res.status === 401 && !url.startsWith("/api/auth/")) onSignedOut();
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({ error: `Request failed (${res.status}).` }));
  if (!res.ok) throw new ApiRequestError(res.status, body as ApiError);
  return body as T;
}

const postJson = <T>(url: string, body?: unknown) =>
  request<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

interface DateRange { start?: string; end?: string }

function query(params: Record<string, string | number | null | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") qs.set(k, String(v));
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export const api = {
  session: () => request<AuthState>("/api/auth/session"),
  login: (c: Credentials) => postJson<User>("/api/auth/login", c),
  setup: (c: Credentials) => postJson<User>("/api/auth/setup", c),
  demo: () => postJson<User>("/api/auth/demo"),
  logout: () => postJson<void>("/api/auth/logout"),
  changePassword: (p: PasswordChange) => postJson<void>("/api/auth/password", p),
  users: () => request<User[]>("/api/users"),
  addUser: (u: NewUser) => postJson<User>("/api/users", u),
  listReceipts: (filters: ReceiptQuery = {}, bills = true) =>
    request<Receipt[]>(`/api/receipts${query({ ...filters, bills: bills ? null : "hide" })}`),
  status: () => request<ParserStatus>("/api/status"),
  counts: () => request<ReceiptCounts>("/api/receipts/count"),
  getReceipt: (id: number) => request<Receipt>(`/api/receipts/${id}`),
  summary: (group: SummaryGroup, range: DateRange = {}, bills = true) =>
    request<SummaryRow[]>(`/api/summary${query({ group, ...range, bills: bills ? null : "hide" })}`),
  upload: (file: File) => {
    const form = new FormData();
    form.append("receipt", file);
    return request<UploadResult>("/api/receipts", { method: "POST", body: form });
  },
  addManual: (body: ManualReceipt) => postJson<Receipt>("/api/receipts/manual", body),
  update: (id: number, body: ReceiptUpdate) =>
    request<Receipt>(`/api/receipts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  ask: (question: string) => postJson<AskResult>("/api/ask", { question }),
  remove: (id: number) => request<void>(`/api/receipts/${id}`, { method: "DELETE" }),
};

