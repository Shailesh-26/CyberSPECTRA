import { useMutation } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";

import { Button, FormAlert, PasswordField, TextField } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { buttonClass } from "../lib/buttonClass";
import { AuthLayout } from "./AuthLayout";

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string>();
  const send = useMutation({ mutationFn: () => api.forgotPassword(email), onError: (e) => setError(e instanceof ApiError ? e.message : "Try again.") });

  if (send.isSuccess) {
    return (
      <AuthLayout title="Check your email">
        <p className="flex gap-2.5 text-[15px] leading-relaxed">
          <CircleCheck size={20} className="mt-0.5 shrink-0 text-ok" aria-hidden />
          {send.data.detail}
        </p>
        <p className="mt-4 text-[13.5px] text-muted">
          Running locally without an email server? The link is printed in the backend terminal.
        </p>
        <Link to="/login" className={`press mt-7 w-full ${buttonClass("secondary")}`}>
          Back to log in
        </Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Reset your password" intro="Enter your account email. We will send a link that works for 15 minutes.">
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); setError(undefined); if (!email.trim()) return setError("Enter your email."); send.mutate(); }} noValidate className="space-y-5">
        <FormAlert message={error} />
        <TextField label="Email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        <Button type="submit" loading={send.isPending} className="w-full">Send reset link</Button>
        <Link to="/login" className="block text-center text-[13.5px] text-muted hover:text-text">Back to log in</Link>
      </form>
    </AuthLayout>
  );
}

export function ResetPassword() {
  const location = useLocation();
  const token = new URLSearchParams(location.hash.slice(1)).get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string>();
  const reset = useMutation({
    mutationFn: () => api.resetPassword(token, password),
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors(e.fields);
        setAlert(Object.keys(e.fields).length ? undefined : e.message);
      }
    },
  });

  if (!token) {
    return (
      <AuthLayout title="Link incomplete" intro="This reset link is missing its code. Open the link from your email again, or request a new one.">
        <Link to="/forgot-password" className={`press w-full ${buttonClass("primary")}`}>Request a new link</Link>
      </AuthLayout>
    );
  }
  if (reset.isSuccess) {
    return (
      <AuthLayout title="Password changed">
        <p className="text-[15px] leading-relaxed">{reset.data.detail} Every other device has been logged out.</p>
        <Link to="/login" className={`press mt-7 w-full ${buttonClass("primary")}`}>Log in</Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Choose a new password">
      <form noValidate className="space-y-5" onSubmit={(e: FormEvent) => {
        e.preventDefault(); setAlert(undefined);
        if (password.length < 10) return setErrors({ password: "Use at least 10 characters." });
        if (password !== confirm) return setErrors({ confirm: "The two passwords do not match." });
        setErrors({}); reset.mutate();
      }}>
        <FormAlert message={alert} />
        <PasswordField label="New password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint="At least 10 characters." autoFocus />
        <PasswordField label="Type it again" autoComplete="new-password" maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        <Button type="submit" loading={reset.isPending} className="w-full">Change password</Button>
      </form>
    </AuthLayout>
  );
}
