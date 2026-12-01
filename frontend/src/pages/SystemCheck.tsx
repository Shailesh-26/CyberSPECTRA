import { useCallback, useEffect, useState } from "react";
import { Database, Globe, MonitorCheck, RefreshCw, Server, WifiOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { api, type HealthResponse } from "../lib/api";
import { CapabilitySpectrum } from "../components/CapabilitySpectrum";
import { SpectrumMark } from "../components/SpectrumMark";
import { StatusPill, type CheckState } from "../components/StatusPill";

type Result =
  | { phase: "checking" }
  | { phase: "done"; health: HealthResponse }
  | { phase: "api-down" };

type CheckRow = {
  key: string;
  icon: LucideIcon;
  name: string;
  detail: string;
  state: CheckState;
  stateLabel: string;
  fix?: string;
  /** Where this check's absorption line sits on the spectrum if it fails. */
  linePosition: number;
};

function buildRows(result: Result): CheckRow[] {
  const checking = result.phase === "checking";
  const apiUp = result.phase === "done";
  const health = result.phase === "done" ? result.health : undefined;
  const databaseUp = health?.database === "connected";
  const offline = health?.mode === "offline";

  return [
    {
      key: "website",
      icon: Globe,
      name: "Website",
      detail: "React app loaded in this browser.",
      state: "ok",
      stateLabel: "Working",
      linePosition: 0.19,
    },
    {
      key: "api",
      icon: Server,
      name: "API",
      detail: "FastAPI backend answering at /api.",
      state: checking ? "checking" : apiUp ? "ok" : "fault",
      stateLabel: checking ? "Checking" : apiUp ? "Working" : "Not reachable",
      fix: "Start the backend: open a terminal in the backend folder, activate .venv, then run uvicorn app.main:app --reload",
      linePosition: 0.44,
    },
    {
      key: "database",
      icon: Database,
      name: "Database",
      detail: "PostgreSQL connection used to store every record.",
      state: checking ? "checking" : databaseUp ? "ok" : "fault",
      stateLabel: checking ? "Checking" : databaseUp ? "Connected" : apiUp ? "Not connected" : "Unknown",
      fix: apiUp
        ? "Check that the PostgreSQL service is running and that DATABASE_URL in backend/.env has the right user, password and database name."
        : "The database can only be checked once the API is running.",
      linePosition: 0.69,
    },
    {
      key: "mode",
      icon: offline ? WifiOff : MonitorCheck,
      name: "Mode",
      detail: !health
        ? "Online or offline. Shown once the API is running."
        : offline
          ? "Offline: everything runs on this machine with no internet calls."
          : "Online: internet features such as live threat feeds are allowed.",
      state: checking ? "checking" : apiUp ? "ok" : "fault",
      stateLabel: checking ? "Checking" : health ? (offline ? "Offline" : "Online") : "Unknown",
      linePosition: 0.93,
    },
  ];
}

export function SystemCheck() {
  const [result, setResult] = useState<Result>({ phase: "checking" });
  const [runCount, setRunCount] = useState(0);

  const runChecks = useCallback(async () => {
    setResult({ phase: "checking" });
    try {
      const health = await api.health();
      setResult({ phase: "done", health });
    } catch {
      setResult({ phase: "api-down" });
    }
  }, []);

  useEffect(() => {
    // Runs on page load and every time "Run checks again" is pressed.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void runChecks();
  }, [runChecks, runCount]);

  const rows = buildRows(result);
  const failed = rows.filter((row) => row.state === "fault");
  const health = result.phase === "done" ? result.health : undefined;
  const checkedAt = health ? new Date(health.checked_at).toLocaleTimeString() : undefined;

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1080px] flex-col px-5 sm:px-8">
      <header className="flex items-center justify-between py-6">
        <div className="flex items-center gap-2.5">
          <SpectrumMark />
          <span className="text-[17px] font-semibold tracking-[-0.01em]" style={{ fontStretch: "112%" }}>
            CyberSPECTRA
          </span>
        </div>
        <span className="text-[13px] text-graphite">Version {health?.version ?? "0.1.0"}</span>
      </header>

      <main className="flex-1 pt-10 pb-16 sm:pt-16">
        <h1 className="display-wide max-w-[17ch] text-balance text-[clamp(2rem,5.2vw,3.6rem)] leading-[1.04] text-ink">
          AI-Integrated SOC Supervisory Analytics and Cyber Risk Optimization System
        </h1>
        <p className="mt-5 text-[15px] text-graphite">
          SPECTRA: Supervisory Platform for Evidence-based Cyber Threat and Risk Analytics
        </p>
        <p className="mt-6 max-w-[60ch] text-[17px] leading-relaxed text-graphite">
          This is the Phase 0 foundation. The page below confirms that the website, the API and the database can
          reach each other before any features are built on top of them.
        </p>

        <section className="mt-12" aria-labelledby="spectrum-heading">
          <h2 id="spectrum-heading" className="sr-only">
            Capability spectrum
          </h2>
          <CapabilitySpectrum absorptionLines={failed.map((row) => row.linePosition)} />
          <p className="mt-4 max-w-[64ch] text-[14px] leading-relaxed text-graphite">
            Each band is one of the eight capabilities CyberSPECTRA will assess. A dark line marks missing
            evidence. For now, a line appears for every system check that fails.
          </p>
        </section>

        <section
          className="mt-12 rounded-[14px] border border-rule bg-paper"
          aria-labelledby="checks-heading"
          aria-busy={result.phase === "checking"}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-4 sm:px-6">
            <div>
              <h2 id="checks-heading" className="text-[17px] font-semibold">
                System checks
              </h2>
              <p className="mt-0.5 text-[13.5px] text-graphite" aria-live="polite">
                {result.phase === "checking"
                  ? "Running checks."
                  : failed.length === 0
                    ? `All checks passed at ${checkedAt}.`
                    : `${failed.length} of ${rows.length} checks failed. Fix the steps shown, then run the checks again.`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRunCount((count) => count + 1)}
              disabled={result.phase === "checking"}
              className="inline-flex items-center gap-2 rounded-lg bg-cobalt px-4 py-2 text-[14px] font-medium text-white hover:bg-cobalt-deep disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw size={16} strokeWidth={2.2} aria-hidden />
              Run checks again
            </button>
          </div>

          <ul className="m-0 list-none divide-y divide-rule p-0">
            {rows.map((row) => (
              <li key={row.key} className="grid grid-cols-[auto_1fr] gap-x-4 px-5 py-4 sm:grid-cols-[auto_1fr_auto] sm:px-6">
                <row.icon size={20} strokeWidth={1.8} className="mt-0.5 text-graphite" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[15px] font-medium">{row.name}</p>
                  <p className="mt-0.5 text-[14px] leading-relaxed text-graphite">{row.detail}</p>
                  {row.state === "fault" && row.fix && (
                    <p className="mt-2 max-w-[70ch] text-[13.5px] leading-relaxed text-fault">{row.fix}</p>
                  )}
                </div>
                <div className="col-start-2 mt-3 sm:col-start-3 sm:mt-0 sm:self-start">
                  <StatusPill state={row.state} label={row.stateLabel} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="border-t border-rule py-6 text-[13px] text-graphite">
        CyberSPECTRA major project. Phase 0: foundation.
      </footer>
    </div>
  );
}
