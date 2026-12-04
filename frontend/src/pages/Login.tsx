import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";

import { Button, FormAlert, PasswordField, TextField } from "../components/ui";
import { ApiError, api, type LoginResult } from "../lib/api";
import { homeFor } from "../lib/roles";
import { ME_KEY, useMe } from "../lib/session";
import { toast } from "../lib/toast";
import { AuthLayout } from "./AuthLayout";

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

  const finish = (result: LoginResult) => {
    if (result.status === "mfa_required") {
      setStep("mfa");
      setError(undefined);
      return;
    }
    client.setQueryData(ME_KEY, result.me);
    toast(`Welcome back, ${result.me!.user.full_name.split(" ")[0]}.`);
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from && from.startsWith("/app") ? from : homeFor(result.me!), { replace: true });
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
    mutationFn: () => api.verifyMfa(useRecovery ? { recovery_code: code } : { code }),
    onSuccess: finish,
    onError: fail,
  });

  if (me) return <Navigate to={homeFor(me)} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    if (step === "password") {
      if (!email.trim() || !password) return setError("Enter your email and password.");
      login.mutate();
    } else {
      if (!code.trim()) return setError(useRecovery ? "Enter a recovery code." : "Enter the 6-digit code.");
      verify.mutate();
    }
  };

  return (
    <AuthLayout
      title={step === "password" ? "Log in" : "Two-step check"}
      intro={
        step === "password" ? (
          <>
            New here?{" "}
            <Link to="/signup" className="font-medium text-text underline underline-offset-4">
              Create an entity workspace
            </Link>
          </>
        ) : useRecovery ? (
          "Enter one of the recovery codes you saved when you turned on two-step login."
        ) : (
          "Open your authenticator app and enter the 6-digit code for CyberSPECTRA."
        )
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormAlert message={error} />
        <AnimatePresence mode="wait" initial={false}>
          {step === "password" ? (
            <motion.div key="password" className="space-y-5" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }}>
              <TextField label="Email" type="email" autoComplete="username" inputMode="email" maxLength={254} value={email}
                onChange={(e) => setEmail(e.target.value)} autoFocus />
              <div>
                <PasswordField label="Password" autoComplete="current-password" maxLength={128} value={password}
                  onChange={(e) => setPassword(e.target.value)} shakeKey={shake} invalid={shake > 0 && Boolean(error)} />
                <Link to="/forgot-password" className="mt-2 inline-block text-[13.5px] text-muted underline-offset-4 hover:text-text hover:underline">
                  Forgot your password?
                </Link>
              </div>
            </motion.div>
          ) : (
            <motion.div key="mfa" className="space-y-4" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.22 }}>
              <TextField
                label={useRecovery ? "Recovery code" : "Authentication code"}
                autoComplete={useRecovery ? "off" : "one-time-code"}
                inputMode={useRecovery ? "text" : "numeric"}
                maxLength={useRecovery ? 20 : 6}
                value={code}
                onChange={(e) => setCode(useRecovery ? e.target.value : e.target.value.replace(/\D/g, ""))}
                shakeKey={shake}
                autoFocus
                className="[&_input]:text-[20px] [&_input]:tracking-[0.3em]"
              />
              <button type="button" className="text-[13.5px] text-muted underline-offset-4 hover:text-text hover:underline"
                onClick={() => { setUseRecovery((v) => !v); setCode(""); setError(undefined); }}>
                {useRecovery ? "Use the authenticator app instead" : "Lost your phone? Use a recovery code"}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
        <Button type="submit" loading={login.isPending || verify.isPending} className="w-full">
          {step === "password" ? "Log in" : "Verify and log in"}
        </Button>
        {step === "mfa" && (
          <button type="button" className="w-full text-center text-[13.5px] text-muted hover:text-text" onClick={() => { setStep("password"); setCode(""); setError(undefined); }}>
            Start again
          </button>
        )}
      </form>
    </AuthLayout>
  );
}
