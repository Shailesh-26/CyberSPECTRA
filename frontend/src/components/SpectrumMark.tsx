import { Link } from "react-router";

import { CAPABILITIES, bandColor } from "../lib/capabilities";

// The logo mark: the eight capability bands with one gap line.
export function SpectrumMark({ size = 28 }: { size?: number }) {
  const band = 2.5;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" fill="var(--text)" />
      <g transform="translate(6 8)">
        {CAPABILITIES.map((capability, index) => (
          <rect key={capability.key} x={index * band} width={band} height="16" fill={bandColor(index)} />
        ))}
        <rect x="6.2" width="1.3" height="16" fill="var(--signal)" />
      </g>
    </svg>
  );
}

export function Logo({ to = "/" }: { to?: string }) {
  return (
    <Link to={to} className="flex items-center gap-2.5 rounded-md" aria-label="CyberSPECTRA home">
      <SpectrumMark />
      <span className="text-[17px] font-semibold tracking-[-0.01em]" style={{ fontStretch: "112%" }}>
        CyberSPECTRA
      </span>
    </Link>
  );
}
