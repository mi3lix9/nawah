// Native: the platform slider (Material 3 / UIKit), 0–100 in steps of 5.
import { Slider } from "one/ui"

export const RangeInput = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (v: number) => void
}) => (
  <Slider.Root
    aria-label={label}
    value={value}
    min={0}
    max={100}
    step={5}
    onValueChange={(v) => onChange(Math.round(Number(v)))}
    className="w-full max-w-64"
  >
    <Slider.Control>
      <Slider.Track>
        <Slider.Indicator />
        <Slider.Thumb />
      </Slider.Track>
    </Slider.Control>
  </Slider.Root>
)
