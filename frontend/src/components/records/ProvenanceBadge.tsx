import { FlaskConical, ShieldCheck, Workflow } from "lucide-react";

import type { Provenance } from "../../lib/api";
import { PROVENANCE } from "../../lib/format";

const ICON = { synthetic: FlaskConical, real_security: ShieldCheck, real_workflow: Workflow };

/** Every number shown next to data says where that data came from. */
export function ProvenanceBadge({ provenance }: { provenance: Provenance }) {
  const Icon = ICON[provenance];
  const info = PROVENANCE[provenance];
  return (
    <span title={info.note} className="inline-flex items-center gap-1.5 rounded-[7px] border border-line bg-surface-2/60 px-2 py-0.5 text-[12.5px] font-medium text-text">
      <Icon size={13} strokeWidth={2} aria-hidden />
      {info.label}
    </span>
  );
}
