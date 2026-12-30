// A line with links in it: a policy's own spans, or a sentence of the app with "[words](page)" in it.
import type { PolicyPage, PolicySpan } from "@nawah/contracts"
import { Fragment } from "react"
import { cn } from "../../ui/index.ts"
import { openUrl } from "../conversation/message/open.ts"
import { pageOfHref } from "./spans.ts"

const LINK = "font-semibold text-accent-text underline underline-offset-2"

export const Linked = ({
  line,
  onPage,
  onPath,
}: {
  line: ReadonlyArray<PolicySpan>
  /** A link to another policy. */
  onPage: (page: PolicyPage) => void
  /** A link to another page of the app. */
  onPath: (path: string) => void
}) => (
  <>
    {line.map(({ text, bold, href }, i) => {
      if (href === undefined)
        return bold ? (
          <b key={i} className="font-semibold text-ink">
            {text}
          </b>
        ) : (
          <Fragment key={i}>{text}</Fragment>
        )
      const page = pageOfHref(href)
      const path = page === null && href.startsWith("/")
      return (
        <a
          key={i}
          href={href}
          {...(href.startsWith("https:") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          className={cn(LINK, "wrap-anywhere")}
          onClick={(e) => {
            e.preventDefault()
            if (page !== null) onPage(page)
            else if (path) onPath(href)
            else void openUrl(href)
          }}
        >
          {text}
        </a>
      )
    })}
  </>
)
