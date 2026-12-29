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
  is_demo?: boolean;
};

export type Me = {
  user: {
    id: string;
    email: string;
    full_name: string;
    is_platform_admin: boolean;
    mfa_enabled: boolean;
    mfa_required: boolean;
    mfa_setup_required: boolean;
    is_demo?: boolean;
  };
  memberships: { organisation: Organisation; role: Role }[];
};

export type LoginResult = { status: "ok" | "mfa_required"; me: Me | null };

export type SessionInfo = {
  id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  ip: string | null;
  user_agent: string | null;
  current: boolean;
};

export type Member = {
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  joined_at: string;
  mfa_enabled: boolean;
};

export type Invitation = {
  id: string;
  kind: "team" | "entity_link";
  email: string | null;
  role: Role | null;
  created_at: string;
  expires_at: string;
};

export type LinkedOrganisation = { organisation: Organisation; linked_at: string };

export type InvitePreview = {
  organisation_name: string;
  organisation_kind: OrgKind;
  role: Role;
  email: string;
  expires_at: string;
  account_exists: boolean;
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

export type Provenance = "real_security" | "real_workflow" | "synthetic";

export type Dataset = {
  id: string;
  name: string;
  provenance: Provenance;
  source: string;
  profile: string | null;
  seed: number | null;
  period_start: string;
  period_end: string;
  row_counts: Record<string, number>;
  created_at: string;
};

export type Indicators = {
  alerts: number;
  cases: number;
  open_cases: number;
  dispositions: { true_positive: number; benign_positive: number; false_positive: number };
  qualifying: number;
  qualifying_without_escalation: number;
  late_triage: number;
  closed_without_triage: number;
  median_triage_minutes: number | null;
  p90_triage_minutes: number | null;
  silent_sources: number;
  unmonitored_expected: number;
  missing_exports: number;
  failed_exports: number;
  closure_bursts: number;
  top_identical_note_share: number;
};

export type DailyAlerts = { day: string; low: number; medium: number; high: number; critical: number };

export type Submission = {
  period: string;
  export_kind: string;
  status: "received" | "missing" | "failed_parse";
  row_count: number;
  received_at: string | null;
};

export type Overview = {
  organisation: Organisation;
  relation: "member" | "supervisor";
  has_data: boolean;
  datasets: Dataset[];
  window_start: string | null;
  window_end: string | null;
  indicators: Indicators;
  daily: DailyAlerts[];
  tactics: { tactic: string; count: number }[];
  submissions: Submission[];
};

export type CaseRow = {
  id: string;
  external_id: string;
  title: string;
  severity: number;
  status: "open" | "closed";
  disposition: "true_positive" | "benign_positive" | "false_positive" | null;
  asset_name: string | null;
  asset_criticality: number | null;
  analyst: string | null;
  opened_at: string;
  triaged_at: string | null;
  escalated_at: string | null;
  closed_at: string | null;
  alert_count: number;
};

export type AlertRow = {
  id: string;
  external_id: string;
  detected_at: string;
  detector: string;
  rule_name: string;
  tactic: string;
  technique: string | null;
  severity: number;
  asset_name: string | null;
  case_external_id: string | null;
  case_id: string | null;
};

export type Page<T> = { items: T[]; total: number; limit: number; offset: number };

export type CaseDetail = {
  case: CaseRow;
  closure_note: string | null;
  asset_type: string | null;
  policy: string | null;
  events: { occurred_at: string; action: string; analyst: string | null; detail: string | null }[];
  alerts: AlertRow[];
  findings: { id: string; detector_label: string; title: string; state: FindingState; priority: number }[];
};

export type CoverageSource = {
  source_type: string;
  expected_frequency: string;
  required_by: string | null;
  log_source_id: string | null;
  state: "reporting" | "silent" | "never_connected" | "retired";
  last_event_day: string | null;
  daily: (number | null)[];
};

export type Coverage = {
  days: string[];
  assets: {
    id: string;
    name: string;
    asset_type: string;
    criticality: number;
    status: string;
    decommissioned_on: string | null;
    owner_team: string | null;
    sources: CoverageSource[];
  }[];
};

export type Portfolio = {
  supervisor: Organisation;
  entities: {
    organisation: Organisation; linked_at: string; has_data: boolean; indicators: Indicators | null; last_30_days: number[];
    findings: { open_gaps: number; held_back: number; high: number } | null;
  }[];
};

export type DemoInfo = {
  ready: boolean;
  organisations: number;
  rows: number;
  period_end: string | null;
  scenarios: { kind: string; should_flag: boolean; count: number }[];
};

export type CaseQuery = {
  limit?: number;
  offset?: number;
  severity?: number[];
  status?: string;
  disposition?: string;
  escalated?: string;
  flag?: string;
  q?: string;
  sort?: string;
};

export type AlertQuery = { limit?: number; offset?: number; severity?: number[]; tactic?: string; in_case?: string; q?: string };

function query(params: Record<string, string | number | (string | number)[] | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    if (Array.isArray(value)) value.forEach((v) => search.append(key, String(v)));
    else search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export type ExportKind = "alerts" | "cases" | "case_events" | "asset_inventory" | "log_source_health";

export type ColumnProfile = {
  name: string;
  type: string;
  empty: number;
  empty_share: number;
  distinct: number;
  top: { value: string; count: number }[];
  min?: string | null;
  max?: string | null;
};

export type Upload = {
  id: string;
  original_name: string;
  size_bytes: number;
  detected_format: "csv" | "json" | "jsonl" | "parquet";
  encoding: string | null;
  export_kind: ExportKind | null;
  provenance: Provenance | null;
  status: "profiled" | "importing" | "imported" | "failed" | "removed";
  row_count: number;
  progress: number;
  profile: {
    rows: number;
    columns: ColumnProfile[];
    duplicates: number;
    issues: { level: "info" | "warning"; column: string | null; message: string }[];
    kinds: { kind: ExportKind; score: number; missing_required: string[] }[];
    suggestions: Record<string, Record<string, { column: string; confidence: number }>>;
  };
  mapping: Record<string, string>;
  result: {
    inserted?: number;
    updated?: number;
    skipped_duplicates?: number;
    skipped_invalid?: number;
    linked?: number;
    assets_created?: number;
    analysts?: number;
    redacted?: number;
    months?: string[];
    warnings?: string[];
    problems?: { row: number; field: string | null; message: string }[];
  };
  error: string | null;
  created_at: string;
  imported_at: string | null;
  duplicate_of?: string | null;
};

export type SchemaKind = {
  kind: ExportKind;
  label: string;
  fields: { name: string; label: string; kind: string; required: boolean; help: string }[];
};

export type Preview = {
  rows: { row: number; values: Record<string, string | number | null>; problems: { field: string; message: string }[] }[];
  checked: number;
  invalid_rows: number;
  field_problems: Record<string, { count: number; examples: string[] }>;
  problems: string[];
};

/* ------------------------------------------------------------------ Findings (phase 5) */

export type Detector = "missed_escalation" | "late_escalation" | "late_triage" | "closed_without_triage" | "bulk_closure"
  | "note_reuse" | "export_missing";
export type FindingState = "potential_gap" | "submission_incomplete";
export type Band = "high" | "medium" | "low";

export type DetectionRun = {
  id: string;
  status: "running" | "done" | "failed";
  trigger: string;
  started_at: string;
  finished_at: string | null;
  as_of: string | null;
  engine_version: string;
  error: string | null;
};

export type FindingRow = {
  id: string;
  detector: Detector;
  detector_label: string;
  state: FindingState;
  status: "open" | "withdrawn";
  priority: number;
  band: Band;
  title: string;
  summary: string;
  period: string | null;
  subject_kind: "case" | "analyst" | "submission";
  subject_label: string;
  case_id: string | null;
  severity: number | null;
  criticality: number | null;
  first_seen_at: string;
  last_seen_at: string;
  withdrawn_at: string | null;
  organisation: Organisation | null;
};

export type Evidence = {
  position: number;
  role: "subject" | "supporting" | "expected";
  record_kind: "case" | "alert" | "case_event" | "submission" | "policy" | "expected";
  record_id: string | null;
  label: string;
  snapshot: Record<string, unknown>;
  still_present: boolean | null;
};

export type FindingFacts = {
  required?: string;
  recorded?: string;
  limit_minutes?: number;
  actual_minutes?: number;
  open?: boolean;
  held_back?: { month: string; status: "missing" | "failed_parse" } | null;
  priority?: { severity: number | null; criticality: number | null; overrun: number; impact: number; urgency: number };
  count?: number;
  span_minutes?: number;
  untriaged?: number;
  dispositions?: Record<string, number>;
  same_note?: number;
  analyst?: string;
  closures?: string[] | number;
  note?: string;
  share?: number;
  export_kind?: string;
  status?: string;
  blocks?: string;
  [key: string]: unknown;
};

export type FindingDetail = {
  finding: FindingRow;
  facts: FindingFacts;
  evidence: Evidence[];
  fingerprint: string;
  first_run: DetectionRun | null;
  last_run: DetectionRun | null;
  relation: "member" | "supervisor";
};

export type MatrixCell = { checked?: number; clear?: number; gaps?: number; held?: number; unknown?: number; status?: string };
export type MatrixRow = { key: string; label: string; kind: "escalation" | "triage" | "workflow" | "export"; detail: string; cells: Record<string, MatrixCell> };

export type FindingsSummary = {
  organisation: Organisation;
  relation: "member" | "supervisor";
  last_run: DetectionRun | null;
  last_finished: DetectionRun | null;
  by_detector: Record<Detector, { potential_gap: number; submission_incomplete: number }>;
  bands: Record<Band, number>;
  open_gaps: number;
  held_back: number;
  withdrawn: number;
  months: string[];
  matrix: MatrixRow[];
  checked: { cases?: number; closed?: number; unknown_asset?: number };
  rules_source: "own" | "baseline";
  weaker: string[];
  can_run: boolean;
};

export type FindingQuery = {
  limit?: number; offset?: number; detector?: string[]; state?: string; band?: string; period?: string; q?: string;
  status?: string; sort?: string; entity?: string;
};

export type SupervisionSummary = {
  supervisor: Organisation;
  entities: { organisation: Organisation; open_gaps: number; held_back: number; high: number; by_detector: Record<string, number>;
    last_run: DetectionRun | null; weaker: boolean }[];
};

export type Rule = {
  id: string | null;
  key: string;
  name: string;
  reference: string | null;
  min_severity: number;
  min_criticality: number;
  triage_within_minutes: number;
  requires_escalation: boolean;
  escalate_within_minutes: number | null;
  origin: "records" | "baseline" | "custom";
  is_active: boolean;
  version: number;
  scope: string;
  updated_at: string | null;
  updated_by: string | null;
};
export type RuleInput = Pick<Rule, "name" | "reference" | "min_severity" | "min_criticality" | "triage_within_minutes" | "requires_escalation" | "escalate_within_minutes">;

export type WorkflowStandards = {
  require_triage_before_close: boolean;
  bulk_max_closures: number;
  bulk_window_minutes: number;
  note_reuse_max_share: number;
  note_reuse_min_closures: number;
  version: number;
  stored: boolean;
};

export type PolicyChange = {
  id: number;
  changed_at: string;
  changed_by: string | null;
  subject: "rule" | "workflow";
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  weaker_than_baseline: boolean;
};

export type Policies = {
  organisation: Organisation;
  relation: "member" | "supervisor";
  source: "own" | "baseline";
  rules: Rule[];
  baseline: Rule[];
  workflow: WorkflowStandards;
  baseline_workflow: WorkflowStandards;
  weaker: string[];
  history: PolicyChange[];
  can_edit: boolean;
  max_rules: number;
};

export type Scorecard = {
  ready: boolean;
  organisations: number;
  target: number;
  checked_at: string | null;
  scores: { detector: string; label: string; planted: number; flagged: number; true_positive: number; held_back: number;
    precision: number | null; recall: number | null; note: string }[];
};


export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly fields: Record<string, string> = {},
    public readonly body: unknown = undefined,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";

// Minutes without activity before the server ends a session (sent by the server with every session check).
let idleMinutes = 15;
export const idleTimeoutMinutes = () => idleMinutes;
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
      const message = typeof data?.detail === "string" ? data.detail
        : typeof data?.detail?.message === "string" ? data.detail.message : `The server answered with status ${response.status}.`;
      throw new ApiError(message, response.status, fields, data?.detail);
    }
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("The server could not be reached. Check that the backend is running.");
  } finally {
    clearTimeout(timer);
  }
}


/* ------------------------------------------------------------------ Log Lens */

export type LensKind = "time" | "number" | "ip" | "category" | "text" | "id" | "empty";
export type LensRole = "time" | "severity" | "outcome" | "event" | "source_ip" | "destination_ip" | "user" | "host" | "port" | "bytes" | "message";
export type LensColumn = {
  key: string; name: string; kind: LensKind; role?: LensRole; non_empty: number; distinct: number;
  min?: string | null; max?: string | null; top?: { value: string; count: number }[]; chart?: boolean;
};
export type LensSummary = {
  id: string; name: string; source_format: string; format_label: string; status: "processing" | "ready" | "failed";
  row_count: number; size_bytes: number; error: string | null; time_range: [string | null, string | null] | null;
  created_at: string; can_send: boolean;
};
export type LensDataset = LensSummary & {
  profile: { rows: number; format_label: string; columns: LensColumn[]; time_key: string | null; date_only?: boolean;
    time_range: [string | null, string | null] | null; duplicates: number; truncated: boolean; issues: { level: string; message: string }[] };
};
export type LensFilters = {
  time?: [string, string];
  values?: { col: string; values: (string | null)[]; exclude?: boolean }[];
  ranges?: { col: string; min: number; max: number }[];
  q?: string;
};
export type LensPanel = {
  key: string; name: string; role?: LensRole; kind: LensKind; values: { value: string | null; count: number }[];
  more: boolean; rows: number; distinct: number; selected: (string | null)[];
};
export type LensNumber = {
  key: string; name: string; role?: LensRole; min: number; max: number; mean: number; median: number; count: number;
  bins: { from: number; to: number; count: number }[];
};
export type LensInsight =
  | { kind: "peak"; text: string; at: string; until: string; count: number; ratio: number; bucket: string }
  | { kind: "silence"; text: string; from: string; to: string; seconds: number; usual_seconds: number }
  | { kind: "concentration"; text: string; key: string; column: string; value: string; count: number; rows: number }
  | { kind: "failure"; text: string; key: string; column: string; values: string[]; count: number; rows: number }
  | { kind: "quality"; text: string; count: number };
export type LensView = {
  total: number; matched: number; panels: LensPanel[]; numbers: LensNumber[]; insights: LensInsight[];
  heatmap: number[][] | null;
  timeline: null | { bucket: string; bucket_seconds: number; start: string[]; total: number[]; split_key: string | null;
    split_name: string | null; series: { name: string; values: number[] }[]; tz_minutes: number };
};
export type LensRows = { keys: string[]; rows: (string | number | null)[][]; offset: number };

const lensQuery = (filters: LensFilters, tz: number, extra = "") => {
  const f = Object.keys(filters).length ? `f=${encodeURIComponent(JSON.stringify(filters))}&` : "";
  return `?${f}tz=${tz}${extra}`;
};

/** File upload with real progress (fetch cannot report upload progress, XMLHttpRequest can). */
async function uploadFile<T = Upload>(path: string, file: File, idempotencyKey: string | null, onProgress: (share: number) => void): Promise<T> {
  const csrf = await ensureCsrf();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}${path}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader("X-CSRF-Token", csrf);
    if (idempotencyKey) xhr.setRequestHeader("Idempotency-Key", idempotencyKey);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.timeout = 180_000;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data: { detail?: unknown } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(typeof data.detail === "string" ? data.detail : `The server answered with status ${xhr.status}.`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("The server could not be reached. Check that the backend is running."));
    xhr.ontimeout = () => reject(new ApiError("The upload took too long. Try a smaller file."));
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

export const api = {
  health: () => request<HealthResponse>("GET", "/api/health", undefined, 6000),
  me: async (): Promise<Me | null> => {
    const session = await request<{ me: Me | null; idle_timeout_minutes?: number }>("GET", "/api/v1/auth/session");
    if (session.idle_timeout_minutes) idleMinutes = session.idle_timeout_minutes;
    return session.me;
  },
  heartbeat: () => request<{ detail: string }>("GET", "/api/v1/auth/heartbeat"),
  signup: (input: SignupInput) => request<Me>("POST", "/api/v1/auth/signup", input),
  login: (email: string, password: string) => request<LoginResult>("POST", "/api/v1/auth/login", { email, password }),
  verifyMfa: (input: { code?: string; recovery_code?: string }) =>
    request<LoginResult>("POST", "/api/v1/auth/mfa/verify", input),
  logout: () => request<void>("POST", "/api/v1/auth/logout"),
  forgotPassword: (email: string) => request<{ detail: string }>("POST", "/api/v1/auth/password/forgot", { email }),
  resetPassword: (token: string, password: string) =>
    request<{ detail: string }>("POST", "/api/v1/auth/password/reset", { token, password }),
  changePassword: (current_password: string, new_password: string) =>
    request<{ detail: string }>("POST", "/api/v1/auth/password/change", { current_password, new_password }),
  mfa: {
    setup: () => request<{ secret: string; otpauth_uri: string }>("POST", "/api/v1/auth/mfa/setup"),
    enable: (code: string) => request<{ recovery_codes: string[] }>("POST", "/api/v1/auth/mfa/enable", { code }),
    disable: (password: string, code: string) =>
      request<{ detail: string }>("POST", "/api/v1/auth/mfa/disable", { password, code }),
    newRecoveryCodes: (password: string) =>
      request<{ recovery_codes: string[] }>("POST", "/api/v1/auth/mfa/recovery-codes", { password }),
  },
  sessions: {
    list: () => request<SessionInfo[]>("GET", "/api/v1/auth/sessions"),
    revoke: (id: string) => request<void>("DELETE", `/api/v1/auth/sessions/${encodeURIComponent(id)}`),
    revokeOthers: () => request<{ detail: string }>("POST", "/api/v1/auth/sessions/revoke-others"),
  },
  org: {
    members: (orgId: string) => request<Member[]>("GET", `/api/v1/organisations/${orgId}/members`),
    invitations: (orgId: string) => request<Invitation[]>("GET", `/api/v1/organisations/${orgId}/invitations`),
    invite: (orgId: string, email: string, role: Role) =>
      request<{ id: string; email: string; role: Role; link: string; expires_at: string }>(
        "POST",
        `/api/v1/organisations/${orgId}/invitations`,
        { email, role },
      ),
    revokeInvitation: (orgId: string, id: string) =>
      request<void>("DELETE", `/api/v1/organisations/${orgId}/invitations/${id}`),
    linkCode: (orgId: string) =>
      request<{ id: string; code: string; expires_at: string }>("POST", `/api/v1/organisations/${orgId}/link-codes`),
    links: (orgId: string) => request<LinkedOrganisation[]>("GET", `/api/v1/organisations/${orgId}/links`),
    link: (orgId: string, code: string) =>
      request<LinkedOrganisation>("POST", `/api/v1/organisations/${orgId}/link`, { code }),
  },
  invitations: {
    preview: (token: string) => request<InvitePreview>("POST", "/api/v1/invitations/preview", { token }),
    accept: (token: string, full_name?: string, password?: string) =>
      request<Me>("POST", "/api/v1/invitations/accept", { token, full_name, password }),
  },
  demo: {
    status: () => request<{ enabled: boolean; ready: boolean }>("GET", "/api/v1/auth/demo"),
    login: (persona: "supervisor" | "entity") => request<LoginResult>("POST", "/api/v1/auth/demo", { persona }),
  },
  uploads: {
    schema: () => request<SchemaKind[]>("GET", "/api/v1/upload-schema"),
    list: (orgId: string) => request<Upload[]>("GET", `/api/v1/organisations/${orgId}/uploads`),
    get: (orgId: string, id: string) => request<Upload>("GET", `/api/v1/organisations/${orgId}/uploads/${id}`),
    send: (orgId: string, file: File, key: string, onProgress: (share: number) => void) =>
      uploadFile(`/api/v1/organisations/${orgId}/uploads`, file, key, onProgress),
    preview: (orgId: string, id: string, export_kind: string, mapping: Record<string, string>) =>
      request<Preview>("POST", `/api/v1/organisations/${orgId}/uploads/${id}/preview`, { export_kind, mapping }, 30000),
    start: (orgId: string, id: string, export_kind: string, mapping: Record<string, string>, provenance: Provenance) =>
      request<Upload>("POST", `/api/v1/organisations/${orgId}/uploads/${id}/import`, { export_kind, mapping, provenance }),
    remove: (orgId: string, id: string) => request<void>("DELETE", `/api/v1/organisations/${orgId}/uploads/${id}`),
  },
  lens: {
    list: (orgId: string) => request<LensSummary[]>("GET", `/api/v1/organisations/${orgId}/lens`),
    get: (orgId: string, id: string) => request<LensDataset>("GET", `/api/v1/organisations/${orgId}/lens/${id}`),
    add: (orgId: string, file: File, onProgress: (share: number) => void) =>
      uploadFile<LensSummary>(`/api/v1/organisations/${orgId}/lens`, file, null, onProgress),
    view: (orgId: string, id: string, filters: LensFilters, tz: number) =>
      request<LensView>("GET", `/api/v1/organisations/${orgId}/lens/${id}/view${lensQuery(filters, tz)}`, undefined, 30000),
    rows: (orgId: string, id: string, filters: LensFilters, tz: number, offset: number, limit = 200) =>
      request<LensRows>("GET", `/api/v1/organisations/${orgId}/lens/${id}/rows${lensQuery(filters, tz, `&offset=${offset}&limit=${limit}`)}`, undefined, 30000),
    send: (orgId: string, id: string) => request<{ upload_id: string }>("POST", `/api/v1/organisations/${orgId}/lens/${id}/send`, undefined, 60000),
    remove: (orgId: string, id: string) => request<void>("DELETE", `/api/v1/organisations/${orgId}/lens/${id}`),
  },
  records: {
    overview: (orgId: string) => request<Overview>("GET", `/api/v1/organisations/${orgId}/overview`),
    cases: (orgId: string, q: CaseQuery) => request<Page<CaseRow>>("GET", `/api/v1/organisations/${orgId}/cases${query(q)}`),
    case: (orgId: string, caseId: string) => request<CaseDetail>("GET", `/api/v1/organisations/${orgId}/cases/${caseId}`),
    alerts: (orgId: string, q: AlertQuery) => request<Page<AlertRow>>("GET", `/api/v1/organisations/${orgId}/alerts${query(q)}`),
    coverage: (orgId: string) => request<Coverage>("GET", `/api/v1/organisations/${orgId}/coverage`),
    datasets: (orgId: string) => request<Dataset[]>("GET", `/api/v1/organisations/${orgId}/datasets`),
    createSample: (orgId: string, profile: string, days: number) =>
      request<Dataset>("POST", `/api/v1/organisations/${orgId}/datasets/sample`, { profile, days }, 60000),
    deleteDataset: (orgId: string, datasetId: string) =>
      request<void>("DELETE", `/api/v1/organisations/${orgId}/datasets/${datasetId}`),
    portfolio: (orgId: string) => request<Portfolio>("GET", `/api/v1/organisations/${orgId}/portfolio`),
  },
  findings: {
    summary: (orgId: string) => request<FindingsSummary>("GET", `/api/v1/organisations/${orgId}/findings/summary`),
    list: (orgId: string, q: FindingQuery) => request<Page<FindingRow>>("GET", `/api/v1/organisations/${orgId}/findings${query(q)}`),
    get: (orgId: string, id: string) => request<FindingDetail>("GET", `/api/v1/organisations/${orgId}/findings/${id}`),
    exportUrl: (orgId: string, q: FindingQuery) =>
      `${API_BASE}/api/v1/organisations/${orgId}/findings/export.csv${query({ ...q, limit: undefined, offset: undefined, sort: undefined })}`,
    run: (orgId: string) => request<{ detail: string }>("POST", `/api/v1/organisations/${orgId}/detection/run`),
    supervision: (supId: string) => request<SupervisionSummary>("GET", `/api/v1/organisations/${supId}/supervision/summary`),
    queue: (supId: string, q: FindingQuery) =>
      request<Page<FindingRow>>("GET", `/api/v1/organisations/${supId}/supervision/findings${query(q)}`),
  },
  policies: {
    get: (orgId: string) => request<Policies>("GET", `/api/v1/organisations/${orgId}/policies`),
    adoptBaseline: (orgId: string) => request<Policies>("POST", `/api/v1/organisations/${orgId}/policies/adopt-baseline`),
    create: (orgId: string, rule: RuleInput) => request<Rule>("POST", `/api/v1/organisations/${orgId}/policies`, rule),
    update: (orgId: string, id: string, rule: RuleInput, version: number) =>
      request<Rule>("PUT", `/api/v1/organisations/${orgId}/policies/${id}`, { ...rule, version }),
    setActive: (orgId: string, id: string, active: boolean, version: number) =>
      request<Rule>("POST", `/api/v1/organisations/${orgId}/policies/${id}/${active ? "reactivate" : "deactivate"}`, { version }),
    workflow: (orgId: string, values: Omit<WorkflowStandards, "stored">) =>
      request<WorkflowStandards>("PUT", `/api/v1/organisations/${orgId}/workflow-standards`, values),
  },
  admin: {
    demo: () => request<DemoInfo>("GET", "/api/v1/admin/demo"),
    resetDemo: (seed: number, days: number) => request<DemoInfo>("POST", "/api/v1/admin/demo/reset", { seed, days }, 120000),
    organisations: (offset = 0, limit = 10) =>
      request<OrganisationPage>("GET", `/api/v1/admin/organisations?limit=${limit}&offset=${offset}`),
    createSupervisor: (input: {
      organisation_name: string;
      lead_full_name: string;
      lead_email: string;
      lead_password: string;
    }) => request<Organisation>("POST", "/api/v1/admin/supervisors", input),
    audit: () => request<AuditEvent[]>("GET", "/api/v1/admin/audit?limit=20"),
    scorecard: () => request<Scorecard>("GET", "/api/v1/admin/demo/scorecard"),
    verifyAudit: () =>
      request<{ ok: boolean; checked: number; first_broken_id: number | null }>("GET", "/api/v1/admin/audit/verify"),
  },
};
