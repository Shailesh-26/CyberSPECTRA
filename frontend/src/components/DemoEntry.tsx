import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Building2, Landmark, LoaderCircle } from "lucide-react";
import { motion } from "motion/react";
import { useNavigate } from "react-router";

import { ApiError, api } from "../lib/api";
import { homeFor } from "../lib/roles";
import { ME_KEY } from "../lib/session";
import { toast } from "../lib/toast";

const PERSONAS = [
  {
    persona: "supervisor" as const,
    icon: Landmark,
    title: "Supervisor",
    who: "Demo Lead Examiner",
    sees: "Six linked entities side by side: which ones skip escalations, lose log sources or clear backlogs in minutes.",
  },
  {
    persona: "entity" as const,
    icon: Building2,
    title: "Entity CISO",
    who: "Kaveri Cooperative Bank",
    sees: "One bank's own SOC: 90 days of alerts and cases, every case timeline, and which critical assets went silent.",
  },
];

/** One-click entry to the read-only demo workspace. */
export function DemoEntry({ compact = false }: { compact?: boolean }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const status = useQuery({ queryKey: ["demo-status"], queryFn: api.demo.status, staleTime: 60_000 });
  const login = useMutation({
    mutationFn: api.demo.login,
    onSuccess: (result) => {
      client.setQueryData(ME_KEY, result.me);
      toast("You are in the read-only demo.", "info");
      navigate(homeFor(result.me!));
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : "The demo could not be opened.", "fault"),
  });
  const ready = status.data?.ready ?? false;
  if (status.data && !status.data.enabled) return null;

  return (
    <div className={`grid gap-3 ${compact ? "" : "md:grid-cols-2"}`}>
      {PERSONAS.map((p, i) => {
        const busy = login.isPending && login.variables === p.persona;
        return (
          <motion.button
            key={p.persona}
            type="button"
            disabled={!ready || login.isPending}
            onClick={() => login.mutate(p.persona)}
            initial={false}
            transition={{ duration: 0.45, delay: i * 0.08, ease: [0.2, 0.7, 0.1, 1] }}
            className={`group relative flex w-full gap-4 ${compact ? "items-center" : "items-start"} overflow-hidden rounded-[16px] border border-line bg-surface text-left transition-[border-color,transform,box-shadow] duration-300 enabled:hover:-translate-y-0.5 enabled:hover:border-accent enabled:hover:shadow-xl enabled:hover:shadow-black/5 disabled:cursor-not-allowed disabled:opacity-60 ${compact ? "p-3.5" : "p-5"}`}
          >
            <span className={`flex shrink-0 items-center justify-center rounded-[11px] bg-accent text-accent-ink transition-transform duration-300 group-enabled:group-hover:scale-105 ${compact ? "size-10" : "size-12"}`}>
              {busy ? <LoaderCircle size={20} className="animate-spin" aria-hidden /> : <p.icon size={compact ? 19 : 22} strokeWidth={1.8} aria-hidden />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block font-semibold ${compact ? "text-[15px]" : "text-[17px]"}`} style={{ fontStretch: "110%" }}>{p.title}</span>
              <span className="block truncate text-[13px] text-muted">{p.who}</span>
              {!compact && <span className="mt-1.5 block text-[14.5px] leading-relaxed text-muted">{p.sees}</span>}
            </span>
            <ArrowUpRight size={18} className="shrink-0 self-start text-faint transition-[transform,color] duration-300 group-enabled:group-hover:translate-x-0.5 group-enabled:group-hover:-translate-y-0.5 group-enabled:group-hover:text-accent" aria-hidden />
          </motion.button>
        );
      })}
      {status.data && !ready && (
        <p className={`text-[13.5px] text-muted ${compact ? "" : "md:col-span-2"}`}>
          The demo workspace is not built on this server yet. In the backend folder run <code className="rounded bg-surface-2 px-1.5 py-0.5 text-[12.5px]">python -m app.scripts.seed_demo</code>.
        </p>
      )}
    </div>
  );
}
