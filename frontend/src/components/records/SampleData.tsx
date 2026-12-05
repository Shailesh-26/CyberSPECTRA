import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FlaskConical, Upload } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";

import { ApiError, api } from "../../lib/api";
import { toast } from "../../lib/toast";
import { Button, Segmented } from "../ui";

const PROFILES = [
  { value: "strong" as const, label: "Well run" },
  { value: "typical" as const, label: "Typical" },
  { value: "weak" as const, label: "Struggling" },
];

/** Empty state: no records yet. Entity admins and data stewards can fill the workspace with labelled synthetic data. */
export function SampleData({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const client = useQueryClient();
  const [profile, setProfile] = useState<"strong" | "typical" | "weak">("typical");
  const [days, setDays] = useState<"30" | "60" | "90">("60");
  const create = useMutation({
    mutationFn: () => api.records.createSample(orgId, profile, Number(days)),
    onSuccess: () => {
      toast("Simulated records added. Everything they produce is labelled synthetic.");
      client.invalidateQueries({ predicate: (q) => q.queryKey.includes(orgId) });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "Could not create sample data.", "fault"),
  });
  return (
    <motion.section className="relative overflow-hidden rounded-[22px] border border-dashed border-line px-6 py-12 sm:px-10"
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="max-w-[60ch]">
        <h2 className="text-[22px] font-semibold" style={{ fontStretch: "112%" }}>No SOC records yet</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">
          Uploading your own alert and case exports arrives in phase 3. Until then you can fill this workspace with simulated
          records to see every screen working. They are marked synthetic everywhere and can be removed in one click.
        </p>
      </div>
      {canManage ? (
        <div className="mt-8 flex flex-wrap items-end gap-x-6 gap-y-4">
          <div>
            <p className="mb-2 text-[13.5px] font-medium">How well is the simulated SOC run?</p>
            <Segmented label="Simulated SOC quality" options={PROFILES} value={profile} onChange={setProfile} />
          </div>
          <div>
            <p className="mb-2 text-[13.5px] font-medium">Days of records</p>
            <Segmented label="Days of records" options={[{ value: "30" as const, label: "30" }, { value: "60" as const, label: "60" }, { value: "90" as const, label: "90" }]} value={days} onChange={setDays} />
          </div>
          <Button loading={create.isPending} onClick={() => create.mutate()} className="h-11">
            <FlaskConical size={16} aria-hidden /> Fill with simulated records
          </Button>
        </div>
      ) : (
        <p className="mt-6 text-[14px] text-muted">Your entity admin or data steward can add records.</p>
      )}
      <p className="mt-8 flex items-center gap-2 text-[13px] text-faint"><Upload size={15} aria-hidden /> Real uploads: phase 3.</p>
    </motion.section>
  );
}
