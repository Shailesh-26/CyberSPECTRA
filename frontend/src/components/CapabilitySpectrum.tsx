import { CAPABILITIES } from "../lib/capabilities";

type Props = {
  /** Positions (0 to 1 across the strip) where a dark absorption line is drawn. */
  absorptionLines: number[];
};

// The signature visual: eight capability bands. A dark line marks missing evidence.
// In Phase 0 the lines mark failed system checks; later they mark real supervisory gaps.
export function CapabilitySpectrum({ absorptionLines }: Props) {
  return (
    <figure className="m-0">
      <div
        className="spectrum-reveal relative grid h-24 grid-cols-8 overflow-hidden rounded-[10px] sm:h-28"
        role="img"
        aria-label={
          absorptionLines.length === 0
            ? "Capability spectrum with no gaps"
            : `Capability spectrum with ${absorptionLines.length} gap${absorptionLines.length > 1 ? "s" : ""}`
        }
      >
        {CAPABILITIES.map((capability) => (
          <div key={capability.key} style={{ background: capability.color }} />
        ))}
        {absorptionLines.map((position, index) => (
          <span
            key={`${position}-${index}`}
            className="absorption-line absolute inset-y-0 w-[3px] origin-top bg-ink"
            style={{ left: `${position * 100}%`, animationDelay: `${900 + index * 120}ms` }}
          />
        ))}
      </div>
      <figcaption className="mt-3 grid grid-cols-4 gap-x-3 gap-y-1 text-[12.5px] leading-snug text-graphite sm:grid-cols-8">
        {CAPABILITIES.map((capability) => (
          <span key={capability.key}>{capability.label}</span>
        ))}
      </figcaption>
    </figure>
  );
}
