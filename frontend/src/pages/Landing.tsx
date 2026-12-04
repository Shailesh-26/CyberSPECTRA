import { Link } from "react-router";

import { HeroSpectrum } from "../components/HeroSpectrum";
import { Logo } from "../components/SpectrumMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { buttonClass } from "../lib/buttonClass";
import { homeFor } from "../lib/roles";
import { useMe } from "../lib/session";

const STEPS = [
  {
    title: "Submit records",
    text: "An organisation uploads its SOC alert, case and escalation exports. Any common format is read and mapped.",
  },
  {
    title: "Detect gaps",
    text: "Rules, statistics and machine learning look for execution gaps and for evidence that should exist but does not.",
  },
  {
    title: "Confirm findings",
    text: "An examiner reviews each finding with its evidence and an innocent explanation, then confirms or rejects it.",
  },
  {
    title: "Quantify and decide",
    text: "Confirmed weaknesses feed a FAIR risk model. Monte Carlo simulation gives a rupee range and the best fixes for a budget.",
  },
];

function Header() {
  const { data: me } = useMe();
  return (
    <header className="mx-auto flex max-w-[1180px] items-center justify-between gap-4 px-5 py-5 sm:px-8">
      <Logo />
      <nav aria-label="Main" className="hidden items-center gap-7 text-[14.5px] text-muted md:flex">
        <a href="#how" className="hover:text-text">
          How it works
        </a>
        <a href="#modules" className="hover:text-text">
          Modules
        </a>
        <a href="#audience" className="hover:text-text">
          Who it is for
        </a>
      </nav>
      <div className="flex items-center gap-2">
        <ThemeToggle />
        {me ? (
          <Link to={homeFor(me)} className={`press ${buttonClass("primary")}`}>
            Open workspace
          </Link>
        ) : (
          <>
            <Link to="/login" className={`press whitespace-nowrap ${buttonClass("ghost")}`}>
              Log in
            </Link>
            <span className="hidden sm:block">
              <Link to="/signup" className={`press ${buttonClass("primary")}`}>
                Create workspace
              </Link>
            </span>
          </>
        )}
      </div>
    </header>
  );
}

function FindingVignette() {
  return (
    <div className="rounded-[12px] border border-line bg-surface p-4" aria-label="Example finding">
      <p className="text-[12.5px] text-faint">Example finding</p>
      <div className="mt-2 flex items-start justify-between gap-4">
        <div>
          <p className="text-[15px] font-medium">Critical alerts closed without escalation</p>
          <p className="mt-1 text-[13.5px] text-muted">Escalation, linked to 14 cases and the escalation policy</p>
        </div>
        <span className="shrink-0 rounded-md bg-fault-soft px-2 py-0.5 text-[12.5px] font-medium text-fault">High</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-[13px]">
        <span className="rounded-md border border-line px-2 py-1">Evidence</span>
        <span className="rounded-md border border-line px-2 py-1">Innocent explanation</span>
        <span className="rounded-md bg-accent px-2 py-1 text-accent-ink">Confirm</span>
      </div>
    </div>
  );
}

function LossVignette() {
  return (
    <div className="rounded-[12px] border border-line bg-surface p-4" aria-label="Example loss range">
      <p className="text-[12.5px] text-faint">Example loss range, one year</p>
      <div className="relative mt-6 h-2 rounded-full bg-surface-2">
        <div className="absolute inset-y-0 left-[14%] right-[22%] rounded-full bg-accent/30" />
        <span className="absolute -top-1.5 left-[38%] h-5 w-1 rounded-sm bg-accent" aria-hidden />
      </div>
      <div className="mt-3 grid grid-cols-3 text-[13px]">
        <div>
          <p className="text-faint">Low (P10)</p>
          <p className="font-medium">&#8377;18 lakh</p>
        </div>
        <div className="text-center">
          <p className="text-faint">Likely (P50)</p>
          <p className="font-medium">&#8377;42 lakh</p>
        </div>
        <div className="text-right">
          <p className="text-faint">High (P90)</p>
          <p className="font-medium">&#8377;1.1 crore</p>
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  return (
    <div className="min-h-dvh">
      <Header />

      <main>
        <section className="mx-auto max-w-[1180px] px-5 pt-10 pb-16 sm:px-8 sm:pt-20 sm:pb-24">
          <div className="enter max-w-[760px]">
            <h1 className="display-wide text-balance text-[clamp(2.2rem,5.6vw,4.2rem)] leading-[1.02]">
              See where security operations fall short, and what it could cost.
            </h1>
            <p className="mt-6 max-w-[60ch] text-[17.5px] leading-relaxed text-muted">
              CyberSPECTRA reads a SOC&apos;s own alert and case records, finds where reported controls and actual work
              disagree, and turns each confirmed weakness into a rupee range with fixes that fit a budget.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/signup" className={`press ${buttonClass("primary")}`}>
                Create an entity workspace
              </Link>
              <Link to="/login" className={`press ${buttonClass("secondary")}`}>
                Log in
              </Link>
            </div>
          </div>
          <HeroSpectrum />
        </section>

        <section id="how" className="border-t border-line">
          <div className="mx-auto max-w-[1180px] px-5 py-16 sm:px-8 sm:py-24">
            <h2 className="display-wide max-w-[20ch] text-[clamp(1.6rem,3.2vw,2.4rem)] leading-tight">
              From records to rupees in four steps
            </h2>
            <ol className="mt-12 grid list-none gap-10 p-0 md:grid-cols-4 md:gap-8">
              {STEPS.map((step, index) => (
                <li key={step.title} className="relative md:pt-8">
                  <span className="absolute top-0 left-0 hidden h-px w-full bg-line md:block" aria-hidden />
                  <span
                    className="absolute -top-[5px] left-0 hidden size-[11px] rounded-full border-2 border-accent bg-bg md:block"
                    aria-hidden
                  />
                  <p className="text-[13px] text-faint">Step {index + 1}</p>
                  <p className="mt-1 text-[18px] font-semibold">{step.title}</p>
                  <p className="mt-2 text-[15px] leading-relaxed text-muted">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="modules" className="border-t border-line bg-surface/50">
          <div className="mx-auto grid max-w-[1180px] gap-14 px-5 py-16 sm:px-8 sm:py-24 lg:grid-cols-2 lg:gap-16">
            <div>
              <h2 className="text-[clamp(1.4rem,2.4vw,1.9rem)] leading-tight font-semibold" style={{ fontStretch: "115%" }}>
                Supervisory analytics
              </h2>
              <p className="mt-3 max-w-[52ch] text-[16px] leading-relaxed text-muted">
                Finds alerts acknowledged but never investigated, critical cases closed without escalation, copied
                investigation notes and monitoring blind spots. Every finding links back to the records that support it.
              </p>
              <div className="mt-7">
                <FindingVignette />
              </div>
            </div>
            <div>
              <h2 className="text-[clamp(1.4rem,2.4vw,1.9rem)] leading-tight font-semibold" style={{ fontStretch: "115%" }}>
                Risk in rupees
              </h2>
              <p className="mt-3 max-w-[52ch] text-[16px] leading-relaxed text-muted">
                Confirmed weaknesses lower the measured strength of the related controls. The risk model then shows a
                range of possible annual loss, the biggest drivers, and which fixes cut the most risk for the money.
              </p>
              <div className="mt-7">
                <LossVignette />
              </div>
            </div>
          </div>
        </section>

        <section id="audience" className="border-t border-line">
          <div className="mx-auto grid max-w-[1180px] gap-12 px-5 py-16 sm:px-8 sm:py-24 md:grid-cols-[1fr_1fr]">
            <div>
              <h2 className="text-[20px] font-semibold">For supervisors and auditors</h2>
              <ul className="mt-4 space-y-2.5 text-[15.5px] leading-relaxed text-muted">
                <li>Rank entities by the evidence of weakness, not by self-reported scores.</li>
                <li>Review a prioritised queue of findings and alert samples.</li>
                <li>Compare an entity with anonymous peers of the same sector and size.</li>
              </ul>
            </div>
            <div>
              <h2 className="text-[20px] font-semibold">For CISOs and their teams</h2>
              <ul className="mt-4 space-y-2.5 text-[15.5px] leading-relaxed text-muted">
                <li>Check your own SOC before a supervisor does.</li>
                <li>Explain risk to the board in rupees, with the assumptions shown.</li>
                <li>Choose the fixes that reduce the most risk within your budget.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="border-t border-line bg-text text-bg">
          <div className="mx-auto flex max-w-[1180px] flex-col items-start gap-6 px-5 py-14 sm:px-8 md:flex-row md:items-center md:justify-between">
            <div className="max-w-[56ch]">
              <h2 className="text-[22px] font-semibold">Runs online or fully offline</h2>
              <p className="mt-2 text-[15.5px] leading-relaxed opacity-80">
                One setting switches CyberSPECTRA to offline mode for air-gapped review. Analysis and the AI assistant
                then run entirely on the local machine.
              </p>
            </div>
            <Link
              to="/signup"
              className="press inline-flex min-h-10 shrink-0 items-center rounded-lg bg-bg px-4 py-2 text-[14.5px] font-medium text-text hover:opacity-90"
            >
              Create an entity workspace
            </Link>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1180px] flex-col gap-3 px-5 py-8 text-[13.5px] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <p>
          CyberSPECTRA, a B.Tech major project on SIH 2026 problem statements 26157 and 26105. Supervisory Platform for
          Evidence-based Cyber Threat and Risk Analytics.
        </p>
        <div className="flex shrink-0 gap-5 whitespace-nowrap">
          <Link to="/system" className="hover:text-text">
            System status
          </Link>
          <Link to="/login" className="hover:text-text">
            Log in
          </Link>
        </div>
      </footer>
    </div>
  );
}
