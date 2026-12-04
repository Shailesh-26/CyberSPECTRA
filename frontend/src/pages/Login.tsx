import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";

import { Button, FormAlert, PasswordField, TextField } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { homeFor } from "../lib/roles";
import { ME_KEY, useMe } from "../lib/session";
import { AuthLayout } from "./AuthLayout";

export function Login() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [shake, setShake] = useState(0);

  const login = useMutation({
    mutationFn: () => api.login(email, password),
    onSuccess: (result) => {
      client.setQueryData(ME_KEY, result);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from.startsWith("/app") ? from : homeFor(result), { replace: true });
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      if (err instanceof ApiError && err.status === 401) {
        setShake((n) => n + 1);
        setPassword("");
      }
    },
  });

  if (me) return <Navigate to={homeFor(me)} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    login.mutate();
  };

  return (
    <AuthLayout
      title="Log in"
      intro={
        <>
          New here?{" "}
          <Link to="/signup" className="font-medium text-text underline underline-offset-4">
            Create an entity workspace
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormAlert message={error} />
        <TextField
          label="Email"
          type="email"
          autoComplete="username"
          inputMode="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoFocus
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          maxLength={128}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          shakeKey={shake}
          error={shake && error ? " " : undefined}
        />
        <Button type="submit" loading={login.isPending} className="w-full">
          Log in
        </Button>
      </form>
    </AuthLayout>
  );
}
