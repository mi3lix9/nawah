import type { BotTemplatePackage, TemplateFinding } from "@nawah/contracts"
import { digestPackage } from "./digest.ts"
import { error, sortFindings } from "./findings.ts"
import { checkPackage, type ReadTemplate } from "./read.ts"
import { isReservedName } from "./reservedName.ts"
import { scanPackage } from "./scan/index.ts"

/**
 * Checks a package put together from a Bot before it is shared: its limits, what the scan finds, Nawah's own name and,
 * `forPublic`, the licence. `more` are findings from putting it together.
 */
export const finishDraft = (
  candidate: BotTemplatePackage,
  options: { readonly forPublic: boolean; readonly more?: ReadonlyArray<TemplateFinding> },
): ReadTemplate => {
  const { package: pkg, findings } = checkPackage(candidate)
  const reserved = Object.entries({ name: candidate.name, author: candidate.author?.name ?? "" })
    .filter(([, name]) => isReservedName(name))
    .map(([field]) => error("reserved-name", "Only Nawah's own templates may start with its name.", { field }))
  const license =
    options.forPublic && candidate.license === null
      ? [error("license", "A public template needs a licence, such as MIT.", { field: "license" })]
      : []
  return {
    package: pkg,
    digest: pkg === null ? null : digestPackage(pkg),
    findings: sortFindings([
      ...findings,
      ...reserved,
      ...license,
      ...(pkg === null ? [] : scanPackage(pkg)),
      ...(options.more ?? []),
    ]),
  }
}
