import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Building2, Check, LockKeyhole, Mail, PencilLine, UserRound } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";

import { Stagger } from "../components/Stagger";
import { Button, ChoiceCards, FormAlert, PasswordField, PasswordStrength, SelectField, TextField } from "../components/ui";
import { passwordScore } from "../lib/password";
import { ApiError, api, type SignupInput } from "../lib/api";
import { homeFor, labelOf, SECTORS, SIZE_BANDS } from "../lib/roles";
import { SECTOR_OPTIONS, SIZE_OPTIONS } from "../lib/sectorOptions";
import { ME_KEY, useMe } from "../lib/session";
import { toast } from "../lib/toast";
import { AuthLayout } from "./AuthLayout";

const EMPTY: SignupInput = { full_name: "", email: "", password: "", organisation_name: "", sector: "", size_band: "" };
const STEPS = ["You", "Organisation", "Review"] as const;
const STEP_OF: Record<keyof SignupInput, number> = {
  full_name: 0, email: 0, password: 0, organisation_name: 1, sector: 1, size_band: 1,
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Quick checks in the browser for faster feedback. The server checks everything again.
function check(form: SignupInput, step: number): Record<string, string> {
  const errors: Record<string, string> = {};
  if (step === 0) {
    if (form.full_name.trim().length < 2) errors.full_name = "Enter your full name.";
    if (!EMAIL.test(form.email.trim())) errors.email = "Enter a valid email address, like name@bank.in.";
    if (form.password.length < 10) errors.password = "Use at least 10 characters.";
    else if (passwordScore(form.password, form.email).score < 2) errors.password = "Make it stronger: see the checklist below.";
  }
  if (step === 1) {
    if (form.organisation_name.trim().length < 2) errors.organisation_name = "Enter your organisation's name.";
    if (!form.sector) errors.sector = "Choose a sector.";
    if (!form.size_band) errors.size_band = "Choose a size.";
  }
  return errors;
}

function Stepper({ step, onJump }: { step: number; onJump: (i: number) => void }) {
  return (
    <ol className="m-0 mb-7 grid list-none grid-cols-3 gap-2 p-0" aria-label="Sign-up steps">
      {STEPS.map((name, i) => {
        const done = i < step;
        const current = i === step;
        return (
          <li key={name}>
            <button type="button" disabled={i > step} onClick={() => onJump(i)} aria-current={current ? "step" : undefined}
              className="group w-full text-left disabled:cursor-default">
              <span className="block h-1 overflow-hidden rounded-full bg-line">
                <motion.span className="block h-full origin-left rounded-full bg-accent" initial={false}
                  animate={{ scaleX: done || current ? 1 : 0 }} transition={{ duration: 0.45, ease: [0.2, 0.7, 0.1, 1] }} />
              </span>
              <span className={`mt-2 flex items-center gap-1.5 text-[13px] transition-colors ${current ? "font-medium text-text" : done ? "text-text group-hover:text-accent" : "text-faint"}`}>
                <AnimatePresence initial={false}>
                  {done && (
                    <motion.span initial={{ width: 0, opacity: 0 }} animate={{ width: "auto", opacity: 1 }} exit={{ width: 0, opacity: 0 }} className="inline-flex text-accent">
                      <Check size={14} strokeWidth={3} aria-hidden />
                    </motion.span>
                  )}
                </AnimatePresence>
                {i + 1}. {name}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function ReviewRow({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <dt className="text-[13px] text-muted">{label}</dt>
        <dd className="m-0 mt-0.5 truncate text-[15px]">{value}</dd>
      </div>
      <button type="button" onClick={onEdit} aria-label={`Edit ${label.toLowerCase()}`}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text">
        <PencilLine size={16} aria-hidden />
      </button>
    </div>
  );
}

export function Signup() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [form, setForm] = useState<SignupInput>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string>();
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [done, setDone] = useState(false);

  const signup = useMutation({
    mutationFn: () => api.signup(form),
    onSuccess: (result) => {
      setDone(true);
      setTimeout(() => {
        client.setQueryData(ME_KEY, result);
        toast(`Workspace created for ${result.memberships[0]?.organisation.name}.`);
        navigate(homeFor(result), { replace: true });
      }, 520);
    },
    onError: (err) => {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        setErrors(err.fields);
        const first = Math.min(...Object.keys(err.fields).map((k) => STEP_OF[k as keyof SignupInput] ?? 2));
        go(first);
        setAlert("Some fields need attention.");
      } else {
        setAlert(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      }
    },
  });

  if (me && !done) return <Navigate to={homeFor(me)} replace />;

  const go = (next: number) => {
    setDirection(next > step ? 1 : -1);
    setStep(next);
  };

  const set = (key: keyof SignupInput) => (value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key])
      setErrors((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
  };
  const blur = (key: keyof SignupInput) => () => {
    setTouched((t) => ({ ...t, [key]: true }));
    const found = check(form, STEP_OF[key]);
    if (form[key] && found[key]) setErrors((e) => ({ ...e, [key]: found[key] }));
  };
  const ok = (key: keyof SignupInput) => Boolean(touched[key] && form[key] && !check(form, STEP_OF[key])[key]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAlert(undefined);
    if (step < 2) {
      const found = check(form, step);
      setErrors(found);
      if (Object.keys(found).length) return;
      go(step + 1);
      return;
    }
    signup.mutate();
  };

  const sector = SECTOR_OPTIONS.find((s) => s.value === form.sector);

  return (
    <AuthLayout
      wide
      title={["Create an entity workspace", "Tell us about your organisation", "Check and create"][step]}
      intro={
        step === 0 ? (
          <>
            For an organisation assessing its own SOC. Supervisor workspaces are set up by the platform administrator.
            Already have an account?{" "}
            <Link to="/login" className="font-medium text-text underline decoration-accent decoration-2 underline-offset-4">Log in</Link>
          </>
        ) : step === 1 ? (
          "Sector and size decide which anonymous peer group you are compared with later. Nobody sees your name in a benchmark."
        ) : (
          "You become this workspace's CISO / entity admin. You can invite your team afterwards."
        )
      }
      above={<Stepper step={step} onJump={go} />}
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormAlert message={alert} />
        <div className="relative">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={step}
              custom={direction}
              initial={{ opacity: 0, x: 36 * direction }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -36 * direction }}
              transition={{ type: "spring", duration: 0.42, bounce: 0 }}
            >
              {step === 0 && (
                <Stagger className="space-y-5">
                  <TextField label="Full name" icon={UserRound} autoComplete="name" maxLength={80} value={form.full_name} autoFocus
                    onChange={(e) => set("full_name")(e.target.value)} onBlur={blur("full_name")} error={errors.full_name} valid={ok("full_name")} />
                  <TextField label="Work email" type="email" icon={Mail} inputMode="email" autoComplete="email" maxLength={254}
                    placeholder="name@organisation.in" value={form.email} onChange={(e) => set("email")(e.target.value)}
                    onBlur={blur("email")} error={errors.email} valid={ok("email")} />
                  <PasswordField label="Password" icon={LockKeyhole} autoComplete="new-password" maxLength={128} value={form.password}
                    onChange={(e) => set("password")(e.target.value)} error={errors.password}>
                    <PasswordStrength password={form.password} email={form.email} />
                  </PasswordField>
                </Stagger>
              )}
              {step === 1 && (
                <Stagger className="space-y-5">
                  <TextField label="Organisation name" icon={Building2} autoComplete="organization" maxLength={120} autoFocus
                    value={form.organisation_name} onChange={(e) => set("organisation_name")(e.target.value)}
                    onBlur={blur("organisation_name")} error={errors.organisation_name} valid={ok("organisation_name")} />
                  <SelectField label="Sector" placeholder="Choose a sector" options={SECTOR_OPTIONS} value={form.sector}
                    onChange={set("sector")} error={errors.sector} searchable />
                  <ChoiceCards label="Organisation size" options={SIZE_OPTIONS} value={form.size_band} onChange={set("size_band")} error={errors.size_band} />
                </Stagger>
              )}
              {step === 2 && (
                <Stagger>
                  <dl className="m-0 divide-y divide-line rounded-[14px] border border-line bg-surface px-4">
                    <ReviewRow label="Full name" value={form.full_name} onEdit={() => go(0)} />
                    <ReviewRow label="Work email" value={form.email} onEdit={() => go(0)} />
                    <ReviewRow label="Organisation" value={form.organisation_name} onEdit={() => go(1)} />
                    <ReviewRow label="Sector" value={sector?.label ?? labelOf(SECTORS, form.sector)} onEdit={() => go(1)} />
                    <ReviewRow label="Size" value={labelOf(SIZE_BANDS, form.size_band)} onEdit={() => go(1)} />
                  </dl>
                </Stagger>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="flex gap-2 pt-1">
          <AnimatePresence initial={false}>
            {step > 0 && (
              <motion.div initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: "auto" }} exit={{ opacity: 0, width: 0 }} className="overflow-hidden">
                <Button type="button" variant="secondary" className="h-12" onClick={() => go(step - 1)} aria-label="Back">
                  <ArrowLeft size={17} aria-hidden />
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
          <Button type="submit" loading={signup.isPending} success={done} className="h-12 flex-1 text-[15px]">
            {step < 2 ? "Continue" : "Create workspace"}
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}
