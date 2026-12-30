// Links in a line of a policy, and in the app's sentences about them. Pure.
import { POLICY_PAGES, type PolicyPage, type PolicySpan } from "@nawah/contracts"

/** `/terms` or `terms`: the page of that name. */
export const pageOfHref = (href: string): PolicyPage | null =>
  POLICY_PAGES.find((p) => p === href.replace(/^\//, "")) ?? null

/** "I agree to the [Terms](terms)." as spans. */
export const spansOf = (sentence: string): ReadonlyArray<PolicySpan> =>
  sentence
    .split(/(\[[^\]]+\]\([^)]+\))/)
    .filter(Boolean)
    .map((part) => {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
      return link ? { text: link[1]!, href: `/${link[2]!}` } : { text: part }
    })
