import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { Button, FormAlert, PasswordField, Skeleton, TextField } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { buttonClass } from "../lib/buttonClass";
import { ROLE_LABEL, homeFor } from "../lib/roles";
import { ME_KEY, useMe } from "../lib/session";
import { toast } from "../lib/toast";
import { AuthLayout } from "./AuthLayout";

export function Join() {
  const location = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const token = new URLSearchParams(location.hash.slice(1)).get("token") ?? "";
  const { data: me } = useMe();
  const preview = useQuery({ queryKey: ["invite", token], queryFn: () => api.invitations.preview(token), enabled: token.length >= 20, retry: false });
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string>();
  const accept = useMutation({
    mutationFn: () => api.invitations.accept(token, name || undefined, password || undefined),
    onSuccess: (result) => {
      client.setQueryData(ME_KEY, result);
      toast(`You joined ${preview.data?.organisation_name}.`);
      navigate(homeFor(result), { replace: true });
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors(e.fields);
        setAlert(Object.keys(e.fields).length ? undefined : e.message);
      }
    },
  });

  if (!token || preview.isError) {
    return (
      <AuthLayout title="Invitation not valid" intro="This invitation may have expired, been cancelled or already been used. Ask the person who invited you for a new one.">
        <Link to="/" className={`press w-full ${buttonClass("secondary")}`}>Go to the home page</Link>
      </AuthLayout>
    );
  }
  if (preview.isPending) {
    return (
      <AuthLayout title="Opening your invitation">
        <div className="space-y-3"><Skeleton className="h-5 w-64" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
      </AuthLayout>
    );
  }
  const invite = preview.data;
  const intro = (
    <>
      You are invited to <strong className="text-text">{invite.organisation_name}</strong> as {ROLE_LABEL[invite.role].toLowerCase()}, using{" "}
      <strong className="text-text">{invite.email}</strong>.
    </>
  );

  if (invite.account_exists) {
    const sameUser = me?.user.email === invite.email;
    return (
      <AuthLayout title="Join your team" intro={intro}>
        <FormAlert message={alert} />
        {sameUser ? (
          <Button className="w-full" loading={accept.isPending} onClick={() => accept.mutate()}>Accept invitation</Button>
        ) : (
          <>
            <p className="text-[15px] leading-relaxed">This email already has an account. Log in with it, then open this link again.</p>
            <Link to="/login" className={`press mt-6 w-full ${buttonClass("primary")}`}>Log in</Link>
          </>
        )}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Join your team" intro={intro}>
      <form noValidate className="space-y-5" onSubmit={(e: FormEvent) => {
        e.preventDefault(); setAlert(undefined);
        const found: Record<string, string> = {};
        if (name.trim().length < 2) found.full_name = "Enter your full name.";
        if (password.length < 10) found.password = "Use at least 10 characters.";
        setErrors(found);
        if (!Object.keys(found).length) accept.mutate();
      }}>
        <FormAlert message={alert} />
        <TextField label="Full name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} error={errors.full_name} autoFocus />
        <PasswordField label="Choose a password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint="At least 10 characters." />
        <Button type="submit" loading={accept.isPending} className="w-full">Create account and join</Button>
      </form>
    </AuthLayout>
  );
}
