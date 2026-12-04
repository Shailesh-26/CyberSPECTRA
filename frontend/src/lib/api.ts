// Every API call goes through here: cookies, the CSRF header, timeouts and readable errors.

export type HealthResponse = {
  status: "ok" | "degraded";
  name: string;
  title: string;
  version: string;
  mode: "online" | "offline";
  environment: "development" | "production";
  database: "connected" | "unreachable";
  checked_at: string;
};

export type OrgKind = "supervisor" | "entity";
export type Role =
  | "lead_examiner"
  | "examiner"
  | "auditor"
  | "entity_admin"
  | "data_steward"
  | "executive_viewer";

export type Organisation = {
  id: string;
  name: string;
  kind: OrgKind;
  sector: string | null;
  size_band: string | null;
  created_at: string;
};

export type Me = {
  user: { id: string; email: string; full_name: string; is_platform_admin: boolean };
  memberships: { organisation: Organisation; role: Role }[];
};

export type SignupInput = {
  full_name: string;
  email: string;
  password: string;
  organisation_name: string;
  sector: string;
  size_band: string;
};

export type OrganisationPage = { items: Organisation[]; total: number; limit: number; offset: number };

export type AuditEvent = {
  id: number;
  occurred_at: string;
  action: string;
  actor_user_id: string | null;
  organisation_id: string | null;
  ip: string | null;
  detail: Record<string, unknown>;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";
const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function readCookie(name: string): string | null {
  const match = document.cookie.split("; ").find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

async function ensureCsrf(): Promise<string> {
  const existing = readCookie("cs_csrf");
  if (existing) return existing;
  const response = await fetch(`${API_BASE}/api/v1/auth/csrf`, { credentials: "same-origin" });
  const body = (await response.json()) as { csrf_token: string };
  return readCookie("cs_csrf") ?? body.csrf_token;
}

async function request<T>(method: string, path: string, body?: unknown, timeoutMs = 10000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    if (UNSAFE.has(method)) headers["X-CSRF-Token"] = await ensureCsrf();
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const fields: Record<string, string> = {};
      for (const error of data?.errors ?? []) fields[error.field] = error.message;
      const message = typeof data?.detail === "string" ? data.detail : `The server answered with status ${response.status}.`;
      throw new ApiError(message, response.status, fields);
    }
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("The server could not be reached. Check that the backend is running.");
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  health: () => request<HealthResponse>("GET", "/api/health", undefined, 6000),
  me: async (): Promise<Me | null> => (await request<{ me: Me | null }>("GET", "/api/v1/auth/session")).me,
  signup: (input: SignupInput) => request<Me>("POST", "/api/v1/auth/signup", input),
  login: (email: string, password: string) => request<Me>("POST", "/api/v1/auth/login", { email, password }),
  logout: () => request<void>("POST", "/api/v1/auth/logout"),
  admin: {
    organisations: (offset = 0, limit = 10) =>
      request<OrganisationPage>("GET", `/api/v1/admin/organisations?limit=${limit}&offset=${offset}`),
    createSupervisor: (input: {
      organisation_name: string;
      lead_full_name: string;
      lead_email: string;
      lead_password: string;
    }) => request<Organisation>("POST", "/api/v1/admin/supervisors", input),
    audit: () => request<AuditEvent[]>("GET", "/api/v1/admin/audit?limit=20"),
    verifyAudit: () =>
      request<{ ok: boolean; checked: number; first_broken_id: number | null }>("GET", "/api/v1/admin/audit/verify"),
  },
};
