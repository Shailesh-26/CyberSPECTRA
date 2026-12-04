import { CAPABILITIES, bandColor } from "../lib/capabilities";

type Props = {
  /** Positions (0 to 1 across the strip) where a gap line is drawn. */
  absorptionLines: number[];
  height?: string;
  showCaptions?: boolean;
};

// Eight capability bands. A line in the signal colour marks missing evidence.
export function CapabilitySpectrum({ absorptionLines, height = "h-24 sm:h-28", showCaptions = true }: Props) {
  return (
    <figure className="m-0">
      <div
        className={`spectrum-reveal relative grid ${height} grid-cols-8 overflow-hidden rounded-[10px]`}
        role="img"
        aria-label={
          absorptionLines.length === 0
            ? "Capability spectrum with no gaps"
            : `Capability spectrum with ${absorptionLines.length} gap${absorptionLines.length > 1 ? "s" : ""}`
        }
      >
        {CAPABILITIES.map((capability, index) => (
          <div key={capability.key} style={{ background: bandColor(index) }} />
        ))}
        {absorptionLines.map((position, index) => (
          <span
            key={`${position}-${index}`}
            className="absorption-line absolute inset-y-0 w-[4px] origin-top"
            style={{ left: `${position * 100}%`, animationDelay: `${900 + index * 120}ms` }}
          />
        ))}
      </div>
      {showCaptions && (
        <figcaption className="mt-3 grid grid-cols-4 gap-x-3 gap-y-1 text-[12.5px] leading-snug text-muted sm:grid-cols-8">
          {CAPABILITIES.map((capability) => (
            <span key={capability.key}>{capability.label}</span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
