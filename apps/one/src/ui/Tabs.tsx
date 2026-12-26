import { Segmented, type Segment } from "./Segmented.tsx"

export type Tab = Segment<string>

/** The older name of `Segmented` with `tabs`. */
export const Tabs = ({
  onValueChange,
  tabs,
  ...p
}: {
  label: string
  value: string
  onValueChange: (value: string) => void
  tabs: ReadonlyArray<Tab>
  className?: string
}) => <Segmented {...p} tabs options={tabs} onPick={onValueChange} />
