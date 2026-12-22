import type { TemplateFinding, TemplateFindingRule } from "@nawah/contracts"
import { hideSecrets } from "./scan/secrets.ts"
import { withoutHidden } from "./scan/hiddenText.ts"

/** The most findings one answer carries. Errors come first, so warnings never push one out. */
const MAX_FINDINGS = 100

type Where = { readonly file?: string | null; readonly line?: number | null; readonly field?: string | null }

/** A name the author chose, safe to repeat: no credential, nothing invisible, not endless. */
const repeatable = (name: string) => {
  // Cut well after what is shown, so half a credential at the cut can't be taken for something else.
  const shown = hideSecrets(withoutHidden(name.slice(0, 1000)))
  return shown.length > 200 ? `${shown.slice(0, 200)}…` : shown
}

const finding =
  (level: TemplateFinding["level"]) =>
  (rule: TemplateFindingRule, message: string, where: Where = {}): TemplateFinding => ({
    level,
    rule,
    message,
    file: where.file == null ? null : repeatable(where.file),
    line: where.line ?? null,
    field: where.field == null ? null : repeatable(where.field),
  })

export const error = finding("error")
export const warning = finding("warning")

export const hasErrors = (findings: ReadonlyArray<TemplateFinding>): boolean =>
  findings.some((f) => f.level === "error")

export const sortFindings = (findings: ReadonlyArray<TemplateFinding>): ReadonlyArray<TemplateFinding> =>
  [...findings.filter((f) => f.level === "error"), ...findings.filter((f) => f.level === "warning")].slice(
    0,
    MAX_FINDINGS,
  )
