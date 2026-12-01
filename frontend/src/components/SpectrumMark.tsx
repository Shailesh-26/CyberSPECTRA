import { CAPABILITIES } from "../lib/capabilities";

// The small logo mark: the eight bands with one absorption line.
export function SpectrumMark({ size = 28 }: { size?: number }) {
  const band = 2.5;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" fill="var(--color-ink)" />
      <g transform="translate(6 8)">
        {CAPABILITIES.map((capability, index) => (
          <rect key={capability.key} x={index * band} width={band} height="16" fill={capability.color} />
        ))}
        <rect x="11.2" width="1.2" height="16" fill="var(--color-ink)" />
      </g>
    </svg>
  );
}
