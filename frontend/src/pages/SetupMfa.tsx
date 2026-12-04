import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import QRCode from "qrcode";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";

import { Button, FormAlert, Skeleton, TextField } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { homeFor } from "../lib/roles";
import { ME_KEY, useMe } from "../lib/session";
import { toast } from "../lib/toast";
import { AuthLayout } from "./AuthLayout";

const STEPS = ["Scan", "Confirm", "Save codes"];

function Stepper({ step }: { step: number }) {
  return (
    <ol className="mb-7 flex list-none gap-2 p-0" aria-label="Progress">
      {STEPS.map((label, i) => (
        <li key={label} className="flex-1">
          <div className="h-1 overflow-hidden rounded-full bg-surface-2">
            <motion.div className="h-full origin-left bg-accent" animate={{ scaleX: i <= step ? 1 : 0 }} transition={{ duration: 0.35 }} />
          </div>
          <p className={`mt-1.5 text-[12.5px] ${i === step ? "font-medium text-text" : "text-muted"}`} aria-current={i === step ? "step" : undefined}>{label}</p>
        </li>
      ))}
    </ol>
  );
}

export function SetupMfa() {
  const { data: me, isPending } = useMe();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [qr, setQr] = useState<string>();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  const setup = useMutation({ mutationFn: api.mfa.setup });
  const enable = useMutation({
    mutationFn: () => api.mfa.enable(code),
    onSuccess: (r) => { setCodes(r.recovery_codes); setStep(2); },
    onError: (e) => { setError(e instanceof ApiError ? e.fields.code ?? e.message : "Try again."); setCode(""); },
  });

  const shouldSetup = Boolean(me && !me.user.mfa_enabled);
  const { mutate: startSetup } = setup;
  const started = useRef(false);
  useEffect(() => {
    if (shouldSetup && !started.current) {
      started.current = true;
      startSetup();
    }
  }, [shouldSetup, startSetup]);
  useEffect(() => {
    if (setup.data) QRCode.toDataURL(setup.data.otpauth_uri, { margin: 1, width: 220 }).then(setQr);
  }, [setup.data]);

  if (isPending) return null;
  if (!me) return <Navigate to="/login" replace />;
  if (me.user.mfa_enabled && step < 2) return <Navigate to={homeFor(me)} replace />;

  const finish = async () => {
    await client.invalidateQueries({ queryKey: ME_KEY });
    const fresh = await api.me();
    client.setQueryData(ME_KEY, fresh);
    toast("Two-step login is on.");
    navigate(fresh ? homeFor(fresh) : "/login", { replace: true });
  };
  const text = `CyberSPECTRA recovery codes for ${me.user.email}\nEach code works once.\n\n${codes.join("\n")}\n`;

  return (
    <AuthLayout
      title="Turn on two-step login"
      intro={me.user.mfa_required ? "Your role requires a second step when you log in. It takes about a minute." : "Add a second step to your login with an authenticator app."}
    >
      <Stepper step={step} />
      <AnimatePresence mode="wait" initial={false}>
        {step === 0 && (
          <motion.div key="scan" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }}>
            <p className="text-[15px] leading-relaxed">Scan this with an authenticator app such as Google Authenticator, Microsoft Authenticator or Authy.</p>
            <div className="mt-5 flex items-start gap-5">
              {qr ? <img src={qr} alt="QR code for your authenticator app" width={150} height={150} className="rounded-xl bg-white p-2" /> : <Skeleton className="size-[150px]" />}
              <div className="min-w-0 text-[13.5px]">
                <p className="text-muted">Cannot scan? Type this key:</p>
                <p className="mt-1 font-mono text-[13px] break-all select-all">{setup.data?.secret ?? "..."}</p>
              </div>
            </div>
            <Button className="mt-7 w-full" disabled={!setup.data} onClick={() => setStep(1)}>I have scanned it</Button>
          </motion.div>
        )}
        {step === 1 && (
          <motion.form key="confirm" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }}
            noValidate className="space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); setError(undefined); if (code.length !== 6) return setError("Enter the 6-digit code."); enable.mutate(); }}>
            <FormAlert message={error} />
            <TextField label="Code from the app" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus className="[&_input]:text-[20px] [&_input]:tracking-[0.3em]" />
            <div className="flex gap-3">
              <Button type="button" variant="secondary" onClick={() => setStep(0)}>Back</Button>
              <Button type="submit" className="flex-1" loading={enable.isPending}>Turn on</Button>
            </div>
          </motion.form>
        )}
        {step === 2 && (
          <motion.div key="codes" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }}>
            <p className="text-[15px] leading-relaxed">Save these recovery codes somewhere safe. Each one logs you in once if you lose your phone. They will not be shown again.</p>
            <ol className="mt-4 grid list-none grid-cols-2 gap-2 rounded-xl border border-line bg-bg p-4 font-mono text-[14px]">
              {codes.map((c) => <li key={c}>{c}</li>)}
            </ol>
            <div className="mt-3 flex gap-2">
              <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Codes copied."))}><Copy size={16} aria-hidden /> Copy</Button>
              <Button variant="secondary" onClick={() => {
                const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
                const a = Object.assign(document.createElement("a"), { href: url, download: "cyberspectra-recovery-codes.txt" });
                a.click(); URL.revokeObjectURL(url);
              }}><Download size={16} aria-hidden /> Download</Button>
            </div>
            <label className="mt-6 flex cursor-pointer items-center gap-3 text-[14.5px]">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4 accent-[var(--accent)]" />
              I have saved my recovery codes
            </label>
            <Button className="mt-5 w-full" disabled={!saved} onClick={finish}><Check size={16} aria-hidden /> Finish</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </AuthLayout>
  );
}
