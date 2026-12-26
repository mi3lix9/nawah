import type { ReactNode } from "react"

/** What a step puts in the sheet. */
export interface StepParts {
  readonly title: string
  readonly body: ReactNode
  readonly foot: ReactNode
}
