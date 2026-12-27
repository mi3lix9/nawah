import type { Location } from "@nawah/contracts"
import { cn, Icon } from "../../../ui/index.ts"

/** A map drawn here (no tile server): streets, a park and water laid out from the point, and the pin in the middle. */
export const MapTile = ({
  l,
  className,
}: {
  l: Pick<Location, "latitude" | "longitude"> | null
  className?: string
}) => {
  const seed = l ? Math.abs(Math.round(l.latitude * 1000) * 31 + Math.round(l.longitude * 1000)) : 11
  const r = (k: number) => ((seed * (k + 7)) % 97) / 97
  return (
    <div aria-hidden="true" className={cn("relative w-full overflow-hidden bg-surface-2", className)}>
      <svg viewBox="0 0 300 180" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <path d={`M${190 + r(1) * 40} 0H300V${70 + r(2) * 40}L${200 + r(3) * 30} 60Z`} className="fill-ok opacity-25" />
        <path
          d={`M0 ${130 + r(4) * 20}Q80 ${100 + r(5) * 30} 160 ${140 + r(6) * 20}T300 ${150 + r(7) * 20}V180H0Z`}
          className="fill-accent opacity-25"
        />
        {[
          `M0 ${30 + r(8) * 50}L300 ${50 + r(9) * 60}`,
          `M${50 + r(10) * 60} 0L${80 + r(11) * 80} 180`,
          `M${190 + r(12) * 60} 0L${160 + r(13) * 60} 180`,
          `M0 ${100 + r(14) * 40}L300 ${20 + r(15) * 40}`,
        ].map((d, i) => (
          <path key={d} d={d} fill="none" strokeWidth={i % 2 ? 9 : 13} className="stroke-bg" />
        ))}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center pb-8 text-danger">
        <Icon name="mapPin" size={44} className="fill-bg" />
      </span>
    </div>
  )
}
