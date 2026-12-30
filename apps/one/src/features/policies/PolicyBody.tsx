// One of the server's policies: loading, failed, none, or its text.
import { type PolicyBlock, type PolicyDoc, type PolicyLang, type PolicyPage } from "@nawah/contracts"
import { dirOf, locale } from "@nawah/ui/i18n"
import { useCallback, useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import { Empty, Failed, SkeletonRows } from "../../ui/index.ts"
import { Linked } from "./Linked.tsx"

type Known = PolicyDoc | "loading" | "failed" | "none"

/** A page of the server's, and asking for it again. */
export const usePolicy = (page: PolicyPage, lang: PolicyLang) => {
  const { policy } = useAuth()
  const [known, setKnown] = useState<{ readonly of: string; readonly doc: Known } | null>(null)
  const [tries, setTries] = useState(0)
  const of = `${page} ${lang} ${tries}`
  useEffect(() => {
    let live = true
    const say = (doc: Known) => live && setKnown({ of, doc })
    policy(page, lang).then(
      (doc) => say(doc ?? "none"),
      () => say("failed"),
    )
    return () => {
      live = false
    }
  }, [policy, page, lang, of])
  const again = useCallback(() => setTries((n) => n + 1), [])
  return { doc: known?.of === of ? known.doc : ("loading" as const), again }
}

/** The language of a policy page, and the button that shows it in the other one. */
export const usePolicyLang = (first?: string) => {
  const [lang, setLang] = useState<PolicyLang>(first === "ar" || first === "en" ? first : locale())
  const other: PolicyLang = lang === "ar" ? "en" : "ar"
  return { lang, other: { label: other === "ar" ? "العربية" : "English", lang: other, show: () => setLang(other) } }
}

export const LangButton = ({ other }: { other: ReturnType<typeof usePolicyLang>["other"] }) => (
  <button
    type="button"
    lang={other.lang}
    className="inline-flex min-h-hit shrink-0 items-center justify-center rounded-pill px-3 text-sub font-medium text-ink-2"
    onClick={other.show}
  >
    {other.label}
  </button>
)

type Links = { readonly onPage: (page: PolicyPage) => void; readonly onPath: (path: string) => void }

/** A row of a table as a card: its first cell names it, the others say what they are. No table fits a phone. */
const Rows = ({ block, links }: { block: Extract<PolicyBlock, { type: "table" }>; links: Links }) => (
  <ul className="m-0 flex list-none flex-col gap-2 p-0">
    {block.rows.map(([first = [], ...rest], r) => (
      <li key={r} className="flex flex-col gap-1 rounded-control bg-field px-4 py-3">
        <span className="font-semibold wrap-anywhere text-ink">
          <Linked line={first} {...links} />
        </span>
        {rest.map((cell, c) => (
          <span key={c} className="text-sub wrap-anywhere text-ink-2">
            <span className="text-muted">{block.head[c + 1]}: </span>
            <Linked line={cell} {...links} />
          </span>
        ))}
      </li>
    ))}
  </ul>
)

const Block = ({ block, links }: { block: PolicyBlock; links: Links }) => {
  switch (block.type) {
    case "heading":
      return <h2 className="m-0 pt-3 text-title leading-tight font-bold wrap-anywhere text-ink">{block.text}</h2>
    case "text":
      return (
        <p className="m-0 wrap-anywhere">
          <Linked line={block.line} {...links} />
        </p>
      )
    case "list":
      return (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {block.items.map((line, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden="true" className="shrink-0 text-muted">
                •
              </span>
              <span className="min-w-0 flex-1 wrap-anywhere">
                <Linked line={line} {...links} />
              </span>
            </li>
          ))}
        </ul>
      )
    case "table":
      return <Rows block={block} links={links} />
  }
}

export const PolicyBody = ({ doc, again, ...links }: ReturnType<typeof usePolicy> & Links) => {
  if (doc === "loading")
    return (
      <div role="status" aria-label={t("pol.loading")}>
        <SkeletonRows rows={6} />
      </div>
    )
  if (doc === "failed") return <Failed title={t("pol.failedTitle")} onRetry={again} />
  if (doc === "none") return <Empty icon="info" title={t("pol.noneTitle")} text={t("pol.noneText")} />
  return (
    <article lang={doc.lang} dir={dirOf(doc.lang)} className="flex flex-col gap-3 text-body text-ink-2">
      {doc.effective ? <p className="m-0 text-sub text-muted">{doc.effective}</p> : null}
      {doc.blocks.map((block, i) => (
        <Block key={i} block={block} links={links} />
      ))}
    </article>
  )
}
