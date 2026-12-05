// Browser-side password feedback only. The server applies the real rules (length, common passwords, email name).

export function passwordScore(password: string, email = ""): { score: number; label: string; checks: { label: string; ok: boolean }[] } {
  const name = email.split("@")[0]?.toLowerCase() ?? "";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const checks = [
    { label: "10 or more characters", ok: password.length >= 10 },
    { label: "Mixes letters with numbers or symbols", ok: classes >= 2 && /[A-Za-z]/.test(password) },
    { label: "Does not contain your email name", ok: !(name.length >= 4 && password.toLowerCase().includes(name)) },
  ];
  let score = 0;
  if (password.length >= 10) score = 1;
  if (score && checks.every((c) => c.ok)) score = 2;
  if (score === 2 && (password.length >= 14 || classes >= 3)) score = 3;
  if (score === 3 && password.length >= 16 && classes >= 3) score = 4;
  return { score, label: ["Too short", "Weak", "Fair", "Strong", "Very strong"][score], checks };
}
