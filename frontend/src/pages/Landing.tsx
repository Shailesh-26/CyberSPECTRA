import { Link } from "react-router";

import { DemoEntry } from "../components/DemoEntry";
import { HeroSpectrum } from "../components/HeroSpectrum";
import { SignalField } from "../components/SignalField";
import { Bento } from "../components/landing/Bento";
import { HeroPreview } from "../components/landing/HeroPreview";
import { RotatingHeadline } from "../components/landing/RotatingHeadline";
import { ScrollSteps } from "../components/landing/ScrollSteps";
import { SiteFooter } from "../components/landing/SiteFooter";
import { SiteHeader } from "../components/landing/SiteHeader";
import { buttonClass } from "../lib/buttonClass";

function SectionHeading({ title, text }: { title: string; text: string }) {
  return (
    <div className="max-w-[62ch]">
      <h2 className="display-wide text-balance text-[clamp(1.7rem,3.4vw,2.6rem)] leading-[1.08]">{title}</h2>
      <p className="mt-4 text-[16.5px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

export function Landing() {
  return (
    <div id="top" className="min-h-dvh overflow-x-clip">
      <SiteHeader />

      <main>
        <section className="relative isolate">
          <div className="absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
            <SignalField />
          </div>
          <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 pt-32 pb-20 sm:px-8 sm:pt-40 lg:grid-cols-[1.05fr_1fr] lg:pb-28">
            <div className="enter min-w-0">
              <RotatingHeadline />
              <p className="mt-5 max-w-[56ch] text-[17.5px] leading-relaxed text-muted">
                CyberSPECTRA reads a SOC&apos;s own alert and case records, finds where reported controls and actual work
                disagree, and turns each confirmed weakness into a rupee range with fixes that fit a budget.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/signup" className={`press ${buttonClass("primary")}`}>
                  Create an entity workspace
                </Link>
                <a href="#demo" className={`press ${buttonClass("secondary")}`}>
                  Open the live demo
                </a>
              </div>
            </div>
            <div className="enter min-w-0 [animation-delay:120ms]">
              <HeroPreview />
            </div>
          </div>
        </section>

        <section id="demo" className="border-t border-line">
          <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-20 sm:px-8 sm:py-24 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <SectionHeading
              title="Walk through a working SOC"
              text="The demo holds six fictional entities with 90 days of simulated alerts, cases and log-source health. Some are run well, some are not. Open it as a supervisor or as one bank's CISO; nothing you do there changes anything."
            />
            <DemoEntry />
          </div>
        </section>

        <section id="capabilities" className="border-t border-line">
          <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 sm:py-28">
            <SectionHeading
              title="Eight capabilities, read as one spectrum"
              text="NCIIPC assesses SOCs on eight capabilities. Each is a band here. Hover or tab through the bands to see what CyberSPECTRA checks; the amber lines mark gaps found in an example assessment."
            />
            <div className="mt-12">
              <HeroSpectrum />
            </div>
          </div>
        </section>

        <section id="how" className="border-t border-line bg-surface/40">
          <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 sm:py-28">
            <SectionHeading
              title="From records to rupees in four steps"
              text="Scroll to follow a submission from upload to a budget decision."
            />
            <ScrollSteps />
          </div>
        </section>

        <section id="modules" className="border-t border-line">
          <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 sm:py-28">
            <SectionHeading
              title="Try the modules"
              text="These panels run on sample data in your browser. Open a finding, drag the budget, tamper with the audit trail, switch to offline mode."
            />
            <Bento />
          </div>
        </section>

        <section id="audience" className="border-t border-line bg-surface/40">
          <div className="mx-auto grid max-w-[1200px] gap-12 px-5 py-20 sm:px-8 sm:py-28 md:grid-cols-2">
            {[
              {
                title: "For supervisors and auditors",
                points: [
                  "Rank entities by evidence of weakness, not self-reported scores.",
                  "Work through a prioritised queue of findings and alert samples.",
                  "Compare an entity with anonymous peers of the same sector and size.",
                ],
              },
              {
                title: "For CISOs and their teams",
                points: [
                  "Check your own SOC before a supervisor does.",
                  "Explain risk to the board in rupees, with the assumptions shown.",
                  "Choose the fixes that remove the most risk within your budget.",
                ],
              },
            ].map((group) => (
              <div key={group.title}>
                <h2 className="text-[22px] font-semibold" style={{ fontStretch: "110%" }}>
                  {group.title}
                </h2>
                <ul className="mt-5 space-y-3">
                  {group.points.map((point) => (
                    <li key={point} className="flex gap-3 text-[16px] leading-relaxed text-muted">
                      <span className="mt-2.5 h-0.5 w-4 shrink-0 bg-accent" aria-hidden />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="px-3 py-10 sm:px-5">
          <div className="relative mx-auto max-w-[1200px] overflow-hidden rounded-[28px] bg-text text-bg">
            <div className="absolute inset-0 opacity-60">
              <SignalField spacing={22} />
            </div>
            <div className="relative flex flex-col items-start gap-6 px-6 py-14 sm:px-12 md:flex-row md:items-center md:justify-between">
              <div className="max-w-[54ch]">
                <h2 className="display-wide text-[clamp(1.5rem,2.8vw,2.1rem)] leading-tight">Start with your own SOC</h2>
                <p className="mt-3 text-[16px] leading-relaxed opacity-80">
                  Create an entity workspace, invite your team, and link to your supervisor with a code. Online or fully
                  offline.
                </p>
              </div>
              <Link to="/signup" className="press inline-flex min-h-11 shrink-0 items-center rounded-lg bg-bg px-5 py-2 text-[15px] font-medium text-text hover:opacity-90">
                Create an entity workspace
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
