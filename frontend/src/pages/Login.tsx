import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockKeyhole, Mail } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";

import { DemoEntry } from "../components/DemoEntry";
import { Stagger } from "../components/Stagger";
import { Button, FormAlert, OtpInput, PasswordField, TextField } from "../components/ui";
import { ApiError, api, type LoginResult } from "../lib/api";
import { homeFor } from "../lib/roles";
import { ME_KEY, useMe } from "../lib/session";
import { toast } from "../lib/toast";
import { AuthLayout } from "./AuthLayout";

const slide = (dir: number) => ({
  initial: { opacity: 0, x: 28 * dir },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -28 * dir },
  transition: { type: "spring" as const, duration: 0.4, bounce: 0 },
});

export function Login() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const [step, setStep] = useState<"password" | "mfa">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string>();
  const [shake, setShake] = useState(0);
  const [done, setDone] = useState(false);

  const finish = (result: LoginResult) => {
    if (result.status === "mfa_required") {
      setStep("mfa");
      setError(undefined);
      return;
    }
    setDone(true);
    // A short tick on the button, then into the app.
    setTimeout(() => {
      client.setQueryData(ME_KEY, result.me);
      toast(`Welcome back, ${result.me!.user.full_name.split(" ")[0]}.`);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from.startsWith("/app") ? from : homeFor(result.me!), { replace: true });
    }, 420);
  };

  const fail = (err: unknown) => {
    setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    if (err instanceof ApiError && err.status === 401) {
      setShake((n) => n + 1);
      if (step === "password") setPassword("");
      else setCode("");
      if (err.message.includes("expired")) setStep("password");
    }
  };

  const login = useMutation({ mutationFn: () => api.login(email, password), onSuccess: finish, onError: fail });
  const verify = useMutation({
    mutationFn: (value: string) => api.verifyMfa(useRecovery ? { recovery_code: value } : { code: value }),
    onSuccess: finish,
    onError: fail,
  });

  if (me && !done) return <Navigate to={homeFor(me)} replace />;

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    setError(undefined);
    if (step === "password") {
      if (!email.trim() || !password) {
        setShake((n) => n + 1);
        return setError("Enter your email and password.");
      }
      login.mutate();
    } else {
      if (useRecovery ? !code.trim() : code.length !== 6) return setError(useRecovery ? "Enter a recovery code." : "Enter all 6 digits.");
      verify.mutate(code);
    }
  };

  return (
    <AuthLayout
      title={step === "password" ? "Log in" : "Two-step check"}
      intro={
        step === "password" ? (
          <>
            New here?{" "}
            <Link to="/signup" className="font-medium text-text underline decoration-accent decoration-2 underline-offset-4">
              Create an entity workspace
            </Link>
          </>
        ) : useRecovery ? (
          "Enter one of the recovery codes you saved when you turned on two-step login."
        ) : (
          "Open your authenticator app and enter the 6-digit code for CyberSPECTRA. It is checked as soon as you type the last digit."
        )
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormAlert message={error} />
        <AnimatePresence mode="wait" initial={false}>
          {step === "password" ? (
            <motion.div key="password" {...slide(-1)}>
              <Stagger className="space-y-5">
                <TextField label="Email" type="email" icon={Mail} autoComplete="username" inputMode="email" maxLength={254} value={email}
                  placeholder="you@organisation.in" onChange={(e) => setEmail(e.target.value)} autoFocus invalid={shake > 0 && Boolean(error) && !email} />
                <div>
                  <PasswordField label="Password" icon={LockKeyhole} autoComplete="current-password" maxLength={128} value={password}
                    onChange={(e) => setPassword(e.target.value)} shakeKey={shake} invalid={shake > 0 && Boolean(error)} />
                  <Link to="/forgot-password" className="mt-2.5 inline-block text-[13.5px] text-muted underline-offset-4 hover:text-text hover:underline">
                    Forgot your password?
                  </Link>
                </div>
              </Stagger>
            </motion.div>
          ) : (
            <motion.div key={useRecovery ? "recovery" : "mfa"} className="space-y-4" {...slide(1)}>
              {useRecovery ? (
                <TextField label="Recovery code" autoComplete="off" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)}
                  shakeKey={shake} autoFocus className="[&_input]:tracking-[0.18em]" />
              ) : (
                <OtpInput value={code} onChange={setCode} onComplete={(value) => !verify.isPending && verify.mutate(value)}
                  invalid={Boolean(error)} shakeKey={shake} />
              )}
              <button type="button" className="text-[13.5px] text-muted underline-offset-4 hover:text-text hover:underline"
                onClick={() => { setUseRecovery((v) => !v); setCode(""); setError(undefined); }}>
                {useRecovery ? "Use the authenticator app instead" : "Lost your phone? Use a recovery code"}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
        <Button type="submit" loading={login.isPending || verify.isPending} success={done} className="h-12 w-full text-[15px]">
          {step === "password" ? "Log in" : "Verify and log in"}
        </Button>
        {step === "mfa" && (
          <button type="button" className="w-full text-center text-[13.5px] text-muted hover:text-text" onClick={() => { setStep("password"); setCode(""); setError(undefined); }}>
            Start again
          </button>
        )}
      </form>
      {step === "password" && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }} className="mt-8">
          <div className="mb-3 flex items-center gap-3 text-[13px] text-muted">
            <span className="h-px flex-1 bg-line" />
            Or look around first, no account needed
            <span className="h-px flex-1 bg-line" />
          </div>
          <DemoEntry compact />
        </motion.div>
      )}
    </AuthLayout>
  );
}
