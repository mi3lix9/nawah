// What a call of one of Nawah's own tools will do, on its Approval card: a sentence with the real names, the text as it
// was written, and every other argument. Names and texts are other people's: plain text, with what hides in it shown.
import { actionWords, type Phrase, textDirection } from "@nawah/client"
import type { ApprovalAction } from "@nawah/contracts"
import { Fragment, useMemo } from "react"
import { cn } from "../../../ui/index.ts"
import { codeBox } from "./Code.tsx"
import { Shown } from "../../new/TemplateText.tsx"

/** A long text scrolls in its box on the web; the apps show all of it (as the card's command does). */
const SCROLLS = process.env.ONE_PLATFORM === "web" && "max-h-60 overflow-auto"

const Words = ({ phrase }: { phrase: Phrase }) =>
  phrase.map((part, i) =>
    typeof part === "string" ? (
      <Fragment key={i}>{part}</Fragment>
    ) : (
      // Isolated, so a name's own direction can't move our words around it.
      <Fragment key={i}>
        {"\u2068"}
        <span className="font-semibold wrap-anywhere">
          <Shown text={part.theirs.replace(/\s*\n\s*/g, " ")} />
        </span>
        {"\u2069"}
      </Fragment>
    ),
  )

/** A text line by line, each on its own side whatever the page's language. */
const Lines = ({ text, code = false }: { text: string; code?: boolean }) => {
  const dirOf = (line: string) => (code ? "ltr" : textDirection(line))
  return (
    <div
      // To be scrolled from the keyboard too.
      tabIndex={SCROLLS ? 0 : undefined}
      className={cn(
        codeBox,
        "whitespace-pre-wrap text-ink select-text wrap-anywhere",
        code ? "font-mono text-meta" : "text-sub",
        SCROLLS,
      )}
    >
      {text.split("\n").map((line, i) => (
        <div key={i} dir={dirOf(line)} className={dirOf(line) === "ltr" ? "text-left!" : "text-right!"}>
          {line === "" ? "\u00a0" : <Shown text={line} />}
        </div>
      ))}
    </div>
  )
}

export const ActionDetails = ({ action }: { action: ApprovalAction }) => {
  const { title, text, facts } = useMemo(() => actionWords(action), [action])
  return (
    <div data-action={action.tool} className="flex flex-col gap-3">
      <p className="m-0 text-sub text-ink wrap-anywhere">
        <Words phrase={title} />
      </p>
      {text ? (
        <div className="flex flex-col gap-1">
          <p className="m-0 text-meta font-semibold text-muted">{text.label}</p>
          <Lines text={text.body} />
        </div>
      ) : null}
      {facts.map(({ label, value }, i) => (
        <div key={i} className="flex flex-col gap-1">
          <p className="m-0 text-meta font-semibold text-muted">{label}</p>
          {"code" in value ? (
            <Lines text={value.code} code />
          ) : "text" in value ? (
            <Lines text={value.text} />
          ) : (
            <p className="m-0 text-sub text-ink wrap-anywhere">
              <Words phrase={value} />
            </p>
          )}
        </div>
      ))}
    </div>
  )
}
