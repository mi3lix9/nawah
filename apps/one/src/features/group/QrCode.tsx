import { encode } from "uqr"

/** A code a phone's camera opens. Dark on white on every theme: cameras read it that way. */
export const QrCode = ({ text, label }: { text: string; label: string }) => {
  const { data, size } = encode(text, { ecc: "M", border: 3 })
  const path = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join("")
  return (
    <div role="img" aria-label={label} className="overflow-hidden rounded-control bg-on-color">
      <svg aria-hidden="true" width={176} height={176} viewBox={`0 0 ${size} ${size}`}>
        <path d={path} fill="black" />
      </svg>
    </div>
  )
}
