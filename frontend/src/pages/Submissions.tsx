import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, ArrowRight, Check, CircleAlert, CircleCheck, Download, FileJson, FileSpreadsheet, FileUp, FlaskConical,
  Info, LoaderCircle, ShieldCheck, Table2, Trash2, Workflow, type LucideIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { AppShell } from "../components/AppShell";
import { Dialog } from "../components/Dialog";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { Button, ChoiceCards, SelectField, Skeleton } from "../components/ui";
import { ApiError, api, type ExportKind, type Me, type Provenance, type SchemaKind, type Upload } from "../lib/api";
import { dateTime, num } from "../lib/format";
import { toast } from "../lib/toast";

const MAX_MB = 50;
const KIND_TEXT: Record<ExportKind, { label: string; text: string }> = {
  asset_inventory: { label: "Asset inventory", text: "Assets, how critical they are, and which log sources each should send." },
  cases: { label: "Cases", text: "Investigations with severity, outcome and times." },
  case_events: { label: "Case events", text: "The workflow log: who did what to each case, when." },
  alerts: { label: "Alerts", text: "Detections from your tools, optionally with their case ID." },
  log_source_health: { label: "Log source health", text: "Events received per log source per day." },
};
const ORDER: ExportKind[] = ["asset_inventory", "cases", "case_events", "alerts", "log_source_health"];
const SAMPLES: { kind: ExportKind; file: string; format: string }[] = [
  { kind: "asset_inventory", file: "assets.csv", format: "CSV, semicolons" },
  { kind: "cases", file: "cases.json", format: "JSON" },
  { kind: "case_events", file: "case_events.jsonl", format: "JSON lines" },
  { kind: "alerts", file: "alerts.csv", format: "CSV" },
  { kind: "log_source_health", file: "log_source_health.parquet", format: "Parquet" },
];
const FORMAT_ICON: Record<string, LucideIcon> = { csv: FileSpreadsheet, json: FileJson, jsonl: FileJson, parquet: Table2 };
const PROVENANCE: { value: Provenance; label: string; description: string; icon: LucideIcon }[] = [
  { value: "real_security", label: "Our real SOC data", description: "Exported from your own SIEM, SOAR or ticketing tools.", icon: ShieldCheck },
  { value: "real_workflow", label: "Real workflow data, not SOC", description: "Public IT service data such as the BPI Challenge logs.", icon: Workflow },
  { value: "synthetic", label: "Synthetic or sample data", description: "Generated or sample files, like the ones offered here.", icon: FlaskConical },
];

const entityOf = (me: Me) => me.memberships.find((m) => m.organisation.kind === "entity")!;
const canUpload = (me: Me) => !me.user.is_demo && ["entity_admin", "data_steward"].includes(entityOf(me).role);
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/* ------------------------------------------------------------------ status chip */

function StatusChip({ upload }: { upload: Upload }) {
  const map = {
    profiled: { text: "Waiting for mapping", cls: "bg-surface-2 text-text", icon: Info },
    importing: { text: `Importing ${upload.progress}%`, cls: "bg-accent text-accent-ink", icon: LoaderCircle },
    imported: { text: "Imported", cls: "bg-ok/15 text-ok", icon: CircleCheck },
    failed: { text: "Failed", cls: "bg-fault-soft text-fault", icon: CircleAlert },
    removed: { text: "Removed", cls: "bg-surface-2 text-muted", icon: Info },
  }[upload.status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-[8px] px-2 py-1 text-[12.5px] font-medium whitespace-nowrap ${map.cls}`}>
      <map.icon size={13} className={upload.status === "importing" ? "animate-spin" : ""} aria-hidden /> {map.text}
    </span>
  );
}

/* ------------------------------------------------------------------ list page */

export function Submissions() {
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Submissions">
          <SubmissionsHome me={me} />
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

function SubmissionsHome({ me }: { me: Me }) {
  const orgId = entityOf(me).organisation.id;
  const uploads = useQuery({ queryKey: ["uploads", orgId], queryFn: () => api.uploads.list(orgId),
    refetchInterval: (q) => (q.state.data?.some((u) => u.status === "importing") ? 1500 : false) });
  const done = new Set((uploads.data ?? []).filter((u) => u.status === "imported").map((u) => u.export_kind));
  return (
    <div className="max-w-[1100px]">
      <div className="mb-6 max-w-[72ch]">
        <h2 className="text-[24px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>Submit SOC exports</h2>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted">
          Upload what your SOC tools export: CSV, JSON, JSON lines or Parquet, any column names. CyberSPECTRA recognises the file,
          reports its data quality, suggests how its columns map onto the standard SOC schema, and imports it once you agree.
          Analyst names are replaced by pseudonyms and email or IP addresses are removed from notes on the way in.
        </p>
      </div>

      <ol className="m-0 mb-6 grid list-none gap-2 p-0 sm:grid-cols-5" aria-label="Suggested order">
        {ORDER.map((kind, i) => {
          const sample = SAMPLES.find((s) => s.kind === kind)!;
          return (
            <motion.li key={kind} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
              className={`relative rounded-[14px] border p-3.5 ${done.has(kind) ? "border-accent bg-accent/[0.05]" : "border-line bg-surface"}`}>
              <p className="flex items-center gap-2 text-[13px] font-medium">
                <span className={`flex size-6 items-center justify-center rounded-full text-[12px] ${done.has(kind) ? "bg-accent text-accent-ink" : "bg-surface-2 text-muted"}`}>
                  {done.has(kind) ? <Check size={13} strokeWidth={3} aria-label="Imported" /> : i + 1}
                </span>
                {KIND_TEXT[kind].label}
              </p>
              <a href={`/samples/${sample.file}`} download className="mt-2 inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-accent">
                <Download size={13} aria-hidden /> Sample, {sample.format}
              </a>
            </motion.li>
          );
        })}
      </ol>

      {canUpload(me) ? <Dropzone orgId={orgId} /> : (
        <p className="rounded-[16px] border border-dashed border-line px-5 py-6 text-[14.5px] text-muted">
          {me.user.is_demo ? "The demo is read-only, so uploads are switched off here. Create your own workspace to try them." :
            "Only your entity admin or data steward can upload. You can see every upload and its result below."}
        </p>
      )}

      <section className="mt-10" aria-labelledby="history-h">
        <h3 id="history-h" className="mb-3 text-[16px] font-semibold">Uploads</h3>
        {uploads.isPending ? (
          <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[68px] w-full rounded-[14px]" />)}</div>
        ) : !uploads.data?.length ? (
          <p className="text-[14.5px] text-muted">Nothing uploaded yet. Try one of the sample files above.</p>
        ) : (
          <ul className="m-0 list-none space-y-2 p-0">
            <AnimatePresence initial={false}>
              {uploads.data.map((u, i) => {
                const Icon = FORMAT_ICON[u.detected_format] ?? FileUp;
                return (
                  <motion.li key={u.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 30 }}
                    transition={{ delay: Math.min(i, 8) * 0.03 }}>
                    <Link to={`/app/entity/submissions/${u.id}`} className="group flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border border-line bg-surface px-4 py-3 transition-[border-color,transform] hover:-translate-y-px hover:border-muted/60">
                      <span className="flex size-10 items-center justify-center rounded-[10px] bg-surface-2 text-muted group-hover:text-accent"><Icon size={19} aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14.5px] font-medium">{u.original_name}</span>
                        <span className="block text-[12.5px] text-muted">
                          {u.export_kind ? KIND_TEXT[u.export_kind].label : "Kind not chosen"}, {u.detected_format.toUpperCase()}, {num(u.row_count)} rows, {size(u.size_bytes)}
                        </span>
                      </span>
                      <span className="text-[12.5px] text-faint">{dateTime(u.created_at)}</span>
                      <StatusChip upload={u} />
                      <ArrowRight size={16} className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden />
                    </Link>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ dropzone */

function Dropzone({ orgId }: { orgId: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string>();
  const send = useMutation({
    mutationFn: (f: File) => api.uploads.send(orgId, f, crypto.randomUUID(), setProgress),
    onSuccess: (upload) => {
      client.invalidateQueries({ queryKey: ["uploads", orgId] });
      if (upload.duplicate_of) toast("This exact file was imported before. Rows already in your workspace will be skipped.", "info");
      navigate(`/app/entity/submissions/${upload.id}`);
    },
    onError: (e) => { setError(e instanceof ApiError ? e.message : "The upload failed."); },
  });

  const pick = (f: File | undefined) => {
    if (!f) return;
    setError(undefined);
    setProgress(0);
    if (f.size > MAX_MB * 1024 * 1024) return setError(`The file is larger than ${MAX_MB} MB.`);
    if (f.size === 0) return setError("The file is empty.");
    setFile(f);
    send.mutate(f);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length > 1) toast("One file at a time: the first one is being uploaded.", "info");
    pick(e.dataTransfer.files[0]);
  };

  const busy = send.isPending;
  return (
    <div>
      <motion.button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        animate={{ scale: over ? 1.01 : 1 }}
        transition={{ type: "spring", duration: 0.3, bounce: 0.2 }}
        className={`dropzone relative flex w-full flex-col items-center justify-center overflow-hidden rounded-[22px] px-6 py-12 text-center transition-colors ${over ? "dropzone-active bg-accent/[0.06]" : "bg-surface hover:bg-surface-2/50"} disabled:cursor-progress`}
        aria-label="Choose a file to upload, or drop it here"
      >
        <AnimatePresence mode="wait">
          {busy && file ? (
            <motion.div key="busy" className="w-full max-w-[460px]" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <p className="flex items-center justify-center gap-2 text-[15px] font-medium"><FileUp size={18} className="text-accent" aria-hidden /> {file.name}</p>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
                <motion.div className={`h-full rounded-full bg-accent ${progress >= 1 ? "skeleton-bar" : ""}`} animate={{ width: `${Math.max(4, progress * 100)}%` }} transition={{ duration: 0.2 }} />
              </div>
              <p className="mt-2.5 text-[13px] text-muted">
                {progress < 1 ? `Uploading ${Math.round(progress * 100)}% of ${size(file.size)}` : "Reading the file and checking its quality"}
              </p>
            </motion.div>
          ) : (
            <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col items-center">
              <motion.span animate={{ y: over ? -6 : 0 }} className="flex size-14 items-center justify-center rounded-[16px] bg-accent text-accent-ink">
                <FileUp size={26} strokeWidth={1.8} aria-hidden />
              </motion.span>
              <span className="mt-4 text-[17px] font-semibold" style={{ fontStretch: "108%" }}>{over ? "Drop to upload" : "Drop an export here, or choose a file"}</span>
              <span className="mt-1.5 text-[13.5px] text-muted">CSV, TSV, JSON, JSON lines or Parquet, up to {MAX_MB} MB and 500,000 rows</span>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.button>
      <input ref={input} type="file" className="sr-only" tabIndex={-1} accept=".csv,.tsv,.txt,.json,.jsonl,.ndjson,.parquet"
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      <AnimatePresence>
        {error && (
          <motion.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
            className="mt-3 flex items-start gap-2 rounded-[12px] bg-fault-soft px-3.5 py-3 text-[14px] text-fault">
            <CircleAlert size={17} className="mt-px shrink-0" aria-hidden /> {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ workbench */

export function SubmissionDetail() {
  const { uploadId = "" } = useParams();
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Submission">
          <Workbench me={me} uploadId={uploadId} />
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

const STEPS = ["Check the file", "Map the columns", "Import"] as const;

function Workbench({ me, uploadId }: { me: Me; uploadId: string }) {
  const orgId = entityOf(me).organisation.id;
  const upload = useQuery({
    queryKey: ["upload", orgId, uploadId],
    queryFn: () => api.uploads.get(orgId, uploadId),
    refetchInterval: (q) => (q.state.data?.status === "importing" ? 800 : false),
  });
  const schema = useQuery({ queryKey: ["upload-schema"], queryFn: api.uploads.schema, staleTime: Infinity });
  const [step, setStep] = useState<number | null>(null);
  const [dir, setDir] = useState(1);
  const u = upload.data;
  const auto = !u ? 0 : u.status === "profiled" ? 0 : 2;
  const current = step ?? auto;
  const go = (n: number) => { setDir(n > current ? 1 : -1); setStep(n); };

  if (upload.isPending || schema.isPending) {
    return (
      <div className="max-w-[1100px] space-y-4" aria-busy="true" aria-label="Loading the upload">
        <Skeleton className="h-7 w-80" /><Skeleton className="h-10 w-full max-w-[600px]" />
        <div className="grid gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-[16px]" />)}</div>
        <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-36 rounded-[16px]" />)}</div>
      </div>
    );
  }
  if (upload.isError || !u) return <p className="text-fault">{upload.error?.message ?? "Not found."}</p>;

  return (
    <div className="max-w-[1100px]">
      <Link to="/app/entity/submissions" className="inline-flex items-center gap-1.5 text-[13.5px] text-muted hover:text-text"><ArrowLeft size={15} aria-hidden /> All submissions</Link>
      <div className="mt-3 mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-[24px] leading-tight font-semibold" style={{ fontStretch: "112%" }}>{u.original_name}</h2>
          <p className="mt-1 text-[14px] text-muted">{u.detected_format.toUpperCase()}, {num(u.row_count)} rows, {u.profile.columns.length} columns, {size(u.size_bytes)}, uploaded {dateTime(u.created_at)}</p>
        </div>
        <StatusChip upload={u} />
      </div>

      <nav aria-label="Steps" className="mb-7 grid grid-cols-3 gap-2">
        {STEPS.map((name, i) => {
          const reachable = u.status === "profiled" ? i <= 1 || current === 2 : true;
          return (
            <button key={name} type="button" disabled={!reachable} onClick={() => go(i)} aria-current={current === i ? "step" : undefined} className="text-left disabled:cursor-default">
              <span className="block h-1 overflow-hidden rounded-full bg-line">
                <motion.span className="block h-full origin-left bg-accent" initial={false} animate={{ scaleX: i <= current ? 1 : 0 }} transition={{ duration: 0.4 }} />
              </span>
              <span className={`mt-2 block text-[13px] ${current === i ? "font-medium text-text" : "text-muted"}`}>{i + 1}. {name}</span>
            </button>
          );
        })}
      </nav>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={current} initial={{ opacity: 0, x: 30 * dir }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 * dir }}
          transition={{ type: "spring", duration: 0.4, bounce: 0 }}>
          {current === 0 && <CheckStep u={u} onNext={() => go(1)} />}
          {current === 1 && <MapStep u={u} me={me} schema={schema.data!} onImported={() => go(2)} />}
          {current === 2 && <ImportStep u={u} me={me} onRemap={() => go(1)} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function CheckStep({ u, onNext }: { u: Upload; onNext: () => void }) {
  const p = u.profile;
  const tiles = [
    ["Format", u.detected_format.toUpperCase()],
    ["Rows", num(p.rows)],
    ["Columns", String(p.columns.length)],
    ["Exact copies", num(p.duplicates)],
  ];
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-4">
        {tiles.map(([k, v], i) => (
          <motion.div key={k} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="rounded-[16px] border border-line bg-surface p-4">
            <p className="text-[13px] text-muted">{k}</p>
            <p className="mt-1.5 text-[24px] font-semibold" style={{ fontStretch: "110%" }}>{v}</p>
          </motion.div>
        ))}
      </div>

      <section className="mt-6" aria-labelledby="quality-h">
        <h3 id="quality-h" className="text-[15.5px] font-semibold">Data quality</h3>
        {p.issues.length === 0 ? (
          <p className="mt-2 flex items-center gap-2 text-[14.5px] text-muted"><CircleCheck size={17} className="text-ok" aria-hidden /> No problems found in the file itself. Values are checked again once the columns are mapped.</p>
        ) : (
          <ul className="m-0 mt-3 list-none space-y-2 p-0">
            {p.issues.map((issue, i) => (
              <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}
                className="flex items-start gap-3 rounded-[12px] border border-line bg-surface px-3.5 py-3 text-[14px]">
                {issue.level === "warning" ? <CircleAlert size={17} className="mt-px shrink-0 text-fault" aria-hidden /> : <Info size={17} className="mt-px shrink-0 text-muted" aria-hidden />}
                <span>{issue.column && <span className="font-medium">{issue.column}: </span>}{issue.message}</span>
              </motion.li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-7" aria-labelledby="cols-h">
        <h3 id="cols-h" className="text-[15.5px] font-semibold">Columns found</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {p.columns.map((c, i) => {
            const max = Math.max(1, ...c.top.map((t) => t.count));
            return (
              <motion.div key={c.name} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.03 }}
                className="rounded-[16px] border border-line bg-surface p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 truncate text-[14.5px] font-medium" title={c.name}>{c.name}</p>
                  <span className="shrink-0 rounded-[6px] bg-surface-2 px-1.5 py-0.5 text-[11.5px] text-muted">{c.type}</span>
                </div>
                <div className="mt-2.5 flex items-center gap-2 text-[12px] text-muted">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <motion.span className="block h-full origin-left bg-accent" initial={{ scaleX: 0 }} animate={{ scaleX: 1 - c.empty_share }} transition={{ duration: 0.6, delay: 0.1 }} />
                  </span>
                  {Math.round((1 - c.empty_share) * 100)}% filled
                </div>
                <ul className="m-0 mt-3 list-none space-y-1 p-0">
                  {c.top.slice(0, 4).map((t) => (
                    <li key={t.value} className="relative flex justify-between gap-2 overflow-hidden rounded-[6px] px-1.5 py-0.5 text-[12.5px]">
                      <span className="absolute inset-y-0 left-0 bg-surface-2" style={{ width: `${(t.count / max) * 100}%` }} aria-hidden />
                      <span className="relative truncate">{t.value}</span>
                      <span className="relative shrink-0 text-muted">{num(t.count)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[12px] text-faint">About {num(c.distinct)} different values{c.min ? `, ${c.min} to ${c.max}` : ""}</p>
              </motion.div>
            );
          })}
        </div>
      </section>
      <div className="mt-8 flex justify-end">
        <Button onClick={onNext} className="h-11">Map the columns <ArrowRight size={16} aria-hidden /></Button>
      </div>
    </div>
  );
}

function useDebounced<T>(value: T, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Confidence({ value }: { value?: number }) {
  if (value === undefined) return null;
  const [text, cls] = value >= 0.85 ? ["Strong match", "text-ok"] : value >= 0.6 ? ["Likely", "text-text"] : ["Check this", "text-fault"];
  return <span className={`text-[12px] font-medium ${cls}`}>{text}</span>;
}

function MapStep({ u, me, schema, onImported }: { u: Upload; me: Me; schema: SchemaKind[]; onImported: () => void }) {
  const client = useQueryClient();
  const orgId = entityOf(me).organisation.id;
  const editable = canUpload(me) && (u.status === "profiled" || u.status === "failed");
  const [kind, setKind] = useState<ExportKind>(u.export_kind ?? u.profile.kinds[0].kind);
  const [mapping, setMapping] = useState<Record<string, string>>(u.mapping);
  const [provenance, setProvenance] = useState<Provenance | "">(u.provenance ?? "");
  const [error, setError] = useState<string>();
  const fields = schema.find((s) => s.kind === kind)!.fields;
  const suggestions = u.profile.suggestions[kind] ?? {};
  const columns = u.profile.columns;
  const debounced = useDebounced(JSON.stringify(mapping));
  const missing = fields.filter((f) => f.required && !mapping[f.name]);

  const preview = useQuery({
    queryKey: ["preview", u.id, kind, debounced],
    queryFn: () => api.uploads.preview(orgId, u.id, kind, JSON.parse(debounced)),
    enabled: editable && missing.length === 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const switchKind = (next: string) => {
    const k = next as ExportKind;
    setKind(k);
    setMapping(Object.fromEntries(Object.entries(u.profile.suggestions[k] ?? {}).map(([f, s]) => [f, s.column])));
  };

  const start = useMutation({
    mutationFn: () => api.uploads.start(orgId, u.id, kind, mapping, provenance as Provenance),
    onSuccess: (data) => {
      client.setQueryData(["upload", orgId, u.id], data);
      client.invalidateQueries({ queryKey: ["uploads", orgId] });
      onImported();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "The import could not start."),
  });

  const columnOptions = [{ value: "", label: "Not in this file" }, ...columns.map((c) => ({ value: c.name, label: c.name, description: c.top.slice(0, 2).map((t) => t.value).join(", ") }))];
  const kindOptions = u.profile.kinds.map((k) => ({ value: k.kind, label: KIND_TEXT[k.kind].label, description: `${Math.round(k.score * 100)}% match. ${KIND_TEXT[k.kind].text}` }));
  const usedTwice = new Set(Object.values(mapping).filter((c, i, all) => c && all.indexOf(c) !== i));
  const fp = preview.data?.field_problems ?? {};

  return (
    <div>
      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <SelectField label="What kind of export is this?" placeholder="Choose" options={kindOptions} value={kind} onChange={switchKind}
          hint="Picked from the column names. Change it if it is wrong." />
        <div className="rounded-[14px] border border-line bg-surface p-4 text-[13.5px] leading-relaxed text-muted">
          <p className="font-medium text-text">How mapping works</p>
          Each standard field on the left takes one column of your file. Strong matches were picked for you. The preview below
          converts the first rows as you change things, so you see exactly what will be stored.
        </div>
      </div>

      <div className="mt-6 overflow-hidden rounded-[16px] border border-line bg-surface">
        <table className="w-full border-collapse text-[14px]">
          <thead className="border-b border-line bg-surface-2/40 text-[12.5px] text-muted">
            <tr><th className="px-4 py-2.5 text-left font-medium">Standard field</th><th className="px-3 py-2.5 text-left font-medium">Column in your file</th><th className="hidden px-3 py-2.5 text-left font-medium md:table-cell">Check</th></tr>
          </thead>
          <tbody>
            {fields.map((f) => {
              const column = mapping[f.name] ?? "";
              const problems = fp[f.name];
              return (
                <tr key={f.name} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 align-top">
                    <span className="font-medium">{f.label}</span>{f.required && <span className="ml-1 text-fault" aria-label="required">*</span>}
                    {f.help && <span className="mt-0.5 block text-[12px] text-muted">{f.help}</span>}
                  </td>
                  <td className="w-[45%] px-3 py-2">
                    <SelectField compact label={f.label} placeholder="Not in this file" options={columnOptions} value={column}
                      onChange={(v) => setMapping((m) => { const next = { ...m }; if (v) next[f.name] = v; else delete next[f.name]; return next; })} />
                  </td>
                  <td className="hidden px-3 py-3 align-top md:table-cell">
                    {usedTwice.has(column) ? <span className="text-[12px] font-medium text-fault">Used twice</span>
                      : f.required && !column ? <span className="text-[12px] font-medium text-fault">Required</span>
                      : problems ? <span className="text-[12px] text-fault" title={problems.examples.join("\n")}>{num(problems.count)} {problems.count === 1 ? "row" : "rows"} unreadable</span>
                      : column && suggestions[f.name]?.column === column ? <Confidence value={suggestions[f.name].confidence} />
                      : column ? <span className="text-[12px] text-muted">Chosen by you</span> : <span className="text-[12px] text-faint">Optional</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="mt-7" aria-labelledby="preview-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="preview-h" className="text-[15.5px] font-semibold">Preview</h3>
          {preview.data && (
            <p className="text-[13px] text-muted">
              Checked {num(preview.data.checked)} rows: <span className={preview.data.invalid_rows ? "font-medium text-fault" : "font-medium text-ok"}>{num(preview.data.invalid_rows)} would be skipped</span>
              {preview.isFetching && <LoaderCircle size={13} className="ml-2 inline animate-spin align-[-2px] text-accent" aria-label="Updating" />}
            </p>
          )}
        </div>
        {missing.length > 0 ? (
          <p className="mt-2 text-[14px] text-muted">Choose a column for {missing.map((f) => f.label).join(", ")} to see the preview.</p>
        ) : preview.isError ? (
          <p className="mt-2 text-[14px] text-fault">{preview.error.message}</p>
        ) : !preview.data ? (
          <Skeleton className="mt-3 h-48 w-full rounded-[14px]" />
        ) : (
          <div className={`mt-3 overflow-x-auto rounded-[14px] border border-line bg-surface transition-opacity ${preview.isFetching ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[720px] border-collapse text-[13px]">
              <thead className="border-b border-line bg-surface-2/40 text-muted">
                <tr><th className="px-3 py-2 text-left font-medium">Row</th>{fields.filter((f) => mapping[f.name]).map((f) => <th key={f.name} className="px-3 py-2 text-left font-medium whitespace-nowrap">{f.label}</th>)}</tr>
              </thead>
              <tbody>
                {preview.data.rows.slice(0, 8).map((r) => (
                  <tr key={r.row} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-faint">{r.row}</td>
                    {fields.filter((f) => mapping[f.name]).map((f) => {
                      const bad = r.problems.find((p) => p.field === f.name);
                      const v = r.values[f.name];
                      return (
                        <td key={f.name} className={`max-w-[220px] truncate px-3 py-2 ${bad ? "bg-fault-soft text-fault" : ""}`} title={bad?.message ?? String(v ?? "")}>
                          {bad ? bad.message : v === null || v === undefined ? <span className="text-faint">empty</span> : f.kind === "severity" ? ["", "Low", "Medium", "High", "Critical"][Number(v)] : f.kind === "criticality" ? ["", "Low", "Medium", "High", "Crown jewel"][Number(v)] : f.kind === "datetime" ? String(v).replace("T", " ").replace("+00:00", " UTC") : String(v)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-8" aria-labelledby="prov-h">
        <h3 id="prov-h" className="sr-only">Where the data comes from</h3>
        <ChoiceCards label="Where does this data come from? It is shown next to every number made from it." options={PROVENANCE} value={provenance}
          onChange={(v) => setProvenance(v as Provenance)} columns="sm:grid-cols-3" />
      </section>

      {error && <p role="alert" className="mt-4 rounded-[12px] bg-fault-soft px-3.5 py-3 text-[14px] text-fault">{error}</p>}
      <div className="mt-8 flex flex-wrap items-center justify-end gap-3">
        {!editable && <span className="text-[13.5px] text-muted">{u.status === "imported" ? "Already imported." : "Only the entity admin or data steward can import."}</span>}
        <Button className="h-12 px-6 text-[15px]" loading={start.isPending}
          disabled={!editable || missing.length > 0 || usedTwice.size > 0 || !provenance || preview.isFetching}
          onClick={() => { setError(undefined); start.mutate(); }}>
          Import this file
        </Button>
      </div>
    </div>
  );
}

function ImportStep({ u, me, onRemap }: { u: Upload; me: Me; onRemap: () => void }) {
  const client = useQueryClient();
  const schema = useQuery({ queryKey: ["upload-schema"], queryFn: api.uploads.schema, staleTime: Infinity });
  const fieldLabel = (name: string | null) =>
    schema.data?.find((k) => k.kind === u.export_kind)?.fields.find((f) => f.name === name)?.label ?? name ?? "";
  const navigate = useNavigate();
  const orgId = entityOf(me).organisation.id;
  const [confirm, setConfirm] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.uploads.remove(orgId, u.id),
    onSuccess: () => {
      toast(u.status === "imported" ? "Upload removed, with every record it imported." : "Upload removed.");
      client.invalidateQueries({ predicate: (q) => q.queryKey.includes(orgId) });
      navigate("/app/entity/submissions");
    },
  });
  const r = u.result;
  const stats = useMemo(() => [
    { label: "Imported", value: (r.inserted ?? 0) + (r.updated ?? 0), note: r.updated ? `${num(r.updated)} existing assets updated` : "New records" },
    { label: "Copies skipped", value: r.skipped_duplicates ?? 0, note: "Already in your workspace or repeated in the file" },
    { label: "Rows skipped", value: r.skipped_invalid ?? 0, note: "A required value was missing or unreadable" },
    { label: "Linked", value: r.linked ?? 0, note: "Alerts joined to their cases" },
  ], [r]);

  return (
    <div>
      {u.status === "importing" && (
        <div className="rounded-[20px] border border-line bg-surface px-6 py-10 text-center">
          <div className="relative mx-auto size-[120px]">
            <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
              <circle cx="50" cy="50" r="44" fill="none" stroke="var(--line)" strokeWidth="7" />
              <motion.circle cx="50" cy="50" r="44" fill="none" stroke="var(--accent)" strokeWidth="7" strokeLinecap="round" strokeDasharray={2 * Math.PI * 44}
                animate={{ strokeDashoffset: 2 * Math.PI * 44 * (1 - u.progress / 100) }} transition={{ duration: 0.6 }} />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[26px] font-semibold">{u.progress}%</span>
          </div>
          <p className="mt-4 text-[15px] font-medium">Importing {num(u.row_count)} rows</p>
          <p className="mt-1 text-[13.5px] text-muted">You can leave this page; the import continues on the server.</p>
        </div>
      )}

      {u.status === "failed" && (
        <div className="rounded-[18px] bg-fault-soft px-5 py-4 text-fault">
          <p className="flex items-center gap-2 text-[15px] font-medium"><CircleAlert size={18} aria-hidden /> The import did not complete</p>
          <p className="mt-1 text-[14px]">{u.error}</p>
          <Button variant="secondary" className="mt-3" onClick={onRemap}>Change the mapping and try again</Button>
        </div>
      )}

      {u.status === "imported" && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-4 rounded-[18px] border border-accent bg-accent/[0.06] px-5 py-4">
          <motion.span initial={{ scale: 0.5, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", bounce: 0.5 }}
            className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-ink"><Check size={22} strokeWidth={3} aria-hidden /></motion.span>
          <div className="flex-1">
            <p className="text-[16px] font-semibold">Imported as {u.export_kind ? KIND_TEXT[u.export_kind].label.toLowerCase() : "records"}</p>
            <p className="text-[13.5px] text-muted">Labelled {PROVENANCE.find((p) => p.value === u.provenance)?.label.toLowerCase()}{r.months?.length ? `, covering ${r.months.length} month${r.months.length > 1 ? "s" : ""}` : ""}.</p>
          </div>
          <Link to="/app/entity" className="rounded-[10px] px-3 py-2 text-[14px] font-medium hover:bg-surface-2">Open the overview</Link>
          <Link to="/app/entity/records" className="rounded-[10px] bg-accent px-3.5 py-2 text-[14px] font-medium text-accent-ink">Browse records</Link>
        </motion.div>
      )}

      {(u.status === "imported" || (u.status === "failed" && r.problems)) && (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-4">
            {stats.map((s, i) => (
              <motion.div key={s.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + i * 0.05 }} className="rounded-[16px] border border-line bg-surface p-4">
                <p className="text-[13px] text-muted">{s.label}</p>
                <p className="mt-1.5 text-[26px] font-semibold" style={{ fontStretch: "110%" }}>{num(s.value)}</p>
                <p className="mt-1 text-[12px] text-muted">{s.note}</p>
              </motion.div>
            ))}
          </div>
          {!!r.warnings?.length && (
            <ul className="m-0 mt-5 list-none space-y-2 p-0">
              {r.warnings.map((w) => <li key={w} className="flex items-start gap-2.5 rounded-[12px] border border-line bg-surface px-3.5 py-3 text-[14px]"><Info size={17} className="mt-px shrink-0 text-muted" aria-hidden />{w}</li>)}
            </ul>
          )}
          {!!r.problems?.length && (
            <section className="mt-6">
              <h3 className="text-[15.5px] font-semibold">Rows with problems</h3>
              <p className="mt-0.5 text-[13px] text-muted">Row numbers count the header as row 1, like a spreadsheet. The first 100 are listed.</p>
              <div className="mt-3 max-h-[320px] overflow-auto rounded-[14px] border border-line bg-surface">
                <table className="w-full border-collapse text-[13.5px]">
                  <thead className="sticky top-0 border-b border-line bg-surface text-muted"><tr><th className="px-3 py-2 text-left font-medium">Row</th><th className="px-3 py-2 text-left font-medium">Field</th><th className="px-3 py-2 text-left font-medium">Problem</th></tr></thead>
                  <tbody>{r.problems.map((p, i) => <tr key={i} className="border-b border-line last:border-0"><td className="px-3 py-2">{p.row}</td><td className="px-3 py-2 text-muted">{fieldLabel(p.field)}</td><td className="px-3 py-2">{p.message}</td></tr>)}</tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {canUpload(me) && u.status !== "importing" && (
        <div className="mt-8 flex justify-end">
          <Button variant="ghost" onClick={() => setConfirm(true)}><Trash2 size={15} aria-hidden /> Remove this upload</Button>
        </div>
      )}
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Remove this upload?">
        <p className="text-[15px] leading-relaxed text-muted">
          {u.status === "imported" ? `The file and the ${num((r.inserted ?? 0))} records it imported are deleted. Other uploads stay. This cannot be undone.` : "The stored file is deleted. Nothing was imported from it."}
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(false)}>Keep it</Button>
          <Button loading={remove.isPending} onClick={() => remove.mutate()} className="!bg-fault !text-white"><Trash2 size={15} aria-hidden /> Remove</Button>
        </div>
      </Dialog>
    </div>
  );
}
