import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";

import { Button, FormAlert, PasswordField, SelectField, TextField } from "../components/ui";
import { ApiError, api, type SignupInput } from "../lib/api";
import { SECTORS, SIZE_BANDS, homeFor } from "../lib/roles";
import { ME_KEY, useMe } from "../lib/session";
import { toast } from "../lib/toast";
import { AuthLayout } from "./AuthLayout";

const EMPTY: SignupInput = { full_name: "", email: "", password: "", organisation_name: "", sector: "", size_band: "" };

// Quick checks in the browser for faster feedback. The server checks everything again.
function check(form: SignupInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.full_name.trim().length < 2) errors.full_name = "Enter your full name.";
  if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) errors.email = "Enter a valid email address.";
  if (form.password.length < 10) errors.password = "Use at least 10 characters.";
  if (form.organisation_name.trim().length < 2) errors.organisation_name = "Enter your organisation's name.";
  if (!form.sector) errors.sector = "Choose a sector.";
  if (!form.size_band) errors.size_band = "Choose a size.";
  return errors;
}

export function Signup() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [form, setForm] = useState<SignupInput>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string>();

  const signup = useMutation({
    mutationFn: () => api.signup(form),
    onSuccess: (result) => {
      client.setQueryData(ME_KEY, result);
      toast(`Workspace created for ${result.memberships[0]?.organisation.name}.`);
      navigate(homeFor(result), { replace: true });
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setAlert(Object.keys(err.fields).length ? "Some fields need attention." : err.message);
      } else {
        setAlert("Something went wrong. Try again.");
      }
    },
  });

  if (me) return <Navigate to={homeFor(me)} replace />;

  const set = (key: keyof SignupInput) => (value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key])
      setErrors((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAlert(undefined);
    const found = check(form);
    setErrors(found);
    if (Object.keys(found).length) {
      setAlert("Some fields need attention.");
      return;
    }
    signup.mutate();
  };

  return (
    <AuthLayout
      title="Create an entity workspace"
      intro={
        <>
          For an organisation assessing its own SOC. Supervisor workspaces are set up by the platform administrator.
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-text underline underline-offset-4">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <FormAlert message={alert} />
        <TextField
          label="Full name"
          autoComplete="name"
          maxLength={80}
          value={form.full_name}
          onChange={(e) => set("full_name")(e.target.value)}
          error={errors.full_name}
        />
        <TextField
          label="Work email"
          type="email"
          inputMode="email"
          autoComplete="email"
          maxLength={254}
          value={form.email}
          onChange={(e) => set("email")(e.target.value)}
          error={errors.email}
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          maxLength={128}
          value={form.password}
          onChange={(e) => set("password")(e.target.value)}
          error={errors.password}
          hint="At least 10 characters. Avoid common passwords and your email name."
        />
        <div className="border-t border-line pt-5">
          <TextField
            label="Organisation name"
            autoComplete="organization"
            maxLength={120}
            value={form.organisation_name}
            onChange={(e) => set("organisation_name")(e.target.value)}
            error={errors.organisation_name}
          />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField
            label="Sector"
            placeholder="Choose a sector"
            options={SECTORS}
            value={form.sector}
            onChange={set("sector")}
            error={errors.sector}
          />
          <SelectField
            label="Organisation size"
            placeholder="Choose a size"
            options={SIZE_BANDS}
            value={form.size_band}
            onChange={set("size_band")}
            error={errors.size_band}
          />
        </div>
        <Button type="submit" loading={signup.isPending} className="w-full">
          Create workspace
        </Button>
      </form>
    </AuthLayout>
  );
}
