// A stranger's text, shown as text: no Markdown, no links, no HTML, nothing loaded. What hides in it shows by its code.
import { changedLines, lineDiff, shownLine, textDirection } from "@nawah/client"
import { formatNumber } from "@nawah/ui/i18n"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { t } from "../../i18n.ts"
import { cn } from "../../ui/index.ts"
import { SmallButton } from "../bot/settings/parts.tsx"

/** One line of a template: a name, a description, or a line of a file. */
export const Shown = ({ text }: { text: string }): ReactNode =>
  shownLine(text).map((part, i) =>
    typeof part === "string" ? (
      part
    ) : (
      <span
        key={i}
        dir="ltr"
        role="img"
        aria-label={`${t("gal.hiddenChar")}: ${part.hidden}`}
        className="mx-0.5 inline-block rounded bg-[var(--warn-soft)] px-1 font-mono text-[11px] text-[var(--ink)] ring-1 ring-[var(--warn)]"
      >
        {part.hidden}
      </span>
    ),
  )

const box = "overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--surface-2)]/40"
/** Every line starts on the file's side, whatever the page's language, so indentation reads as it was written. */
const lineClass = (dir: "ltr" | "rtl") =>
  cn(
    "min-w-0 flex-1 py-px pe-3 whitespace-pre-wrap [overflow-wrap:anywhere]",
    dir === "ltr" ? "text-left!" : "text-right!",
  )

/** Lines drawn at once: a file can have 256 KB of them. */
const STEP = 400

/** A whole text with its line numbers; `line` is marked and scrolled to. */
export const TextFile = ({ label, text, line = null }: { label: string; text: string; line?: number | null }) => {
  const dir = textDirection(text)
  const lines = useMemo(() => text.replace(/\n$/, "").split("\n"), [text])
  const [shown, setShown] = useState(Math.max(STEP, (line ?? 0) + 50))
  const marked = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    // Browsers answer with a promise now, which an effect must not return.
    void marked.current?.scrollIntoView?.({ block: "center" })
  }, [])
  const left = lines.length - shown
  return (
    <div role="group" aria-label={label} data-text-file="" className={box}>
      <div dir={dir} className="py-2 text-[13px] leading-relaxed select-text">
        {lines.slice(0, shown).map((words, i) => (
          <div
            key={i}
            ref={i + 1 === line ? marked : undefined}
            data-line={i + 1}
            className={cn("flex", i + 1 === line && "bg-[var(--warn-soft)]")}
          >
            <span
              aria-hidden="true"
              className="w-11 shrink-0 py-px pe-2.5 text-end text-[11px] leading-[21px] text-[var(--muted)] tabular-nums select-none"
            >
              {i + 1}
            </span>
            <span dir="auto" className={lineClass(dir)}>
              {words === "" ? "\u00a0" : <Shown text={words} />}
            </span>
          </div>
        ))}
      </div>
      {left > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] px-3 py-2 text-[13px]">
          <span className="flex-1 text-[var(--muted)]">
            {t("gal.linesLeft", { count: left, n: formatNumber(left) })}
          </span>
          <SmallButton onClick={() => setShown((n) => n + 5 * STEP)}>{t("gal.showMore")}</SmallButton>
        </div>
      ) : null}
    </div>
  )
}

/** What changed between two texts: added and removed lines, with a little of what is around them. */
export const TextChange = ({ label, from, to }: { label: string; from: string; to: string }) => {
  const dir = textDirection(to || from)
  const lines = useMemo(() => changedLines(lineDiff(from.trimEnd(), to.trimEnd())), [from, to])
  const [shown, setShown] = useState(STEP)
  return (
    <div role="group" aria-label={label} className={box}>
      <div dir={dir} className="py-2 text-[13px] leading-relaxed select-text">
        {lines.slice(0, shown).map((line, i) =>
          line === null ? (
            <div key={i} aria-hidden="true" className="ps-9 text-[var(--muted)]">
              …
            </div>
          ) : (
            <div
              key={i}
              className={cn(
                "flex",
                line.kind === "added" && "bg-[color-mix(in_srgb,var(--ok)_14%,transparent)]",
                line.kind === "removed" && "bg-[var(--danger-soft)]",
              )}
            >
              <span
                role="img"
                aria-label={line.kind === "same" ? undefined : t(`gal.line.${line.kind}`)}
                className="w-9 shrink-0 text-center text-[var(--muted)] select-none"
              >
                {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : ""}
              </span>
              <span dir="auto" className={lineClass(dir)}>
                {line.text === "" ? "\u00a0" : <Shown text={line.text} />}
              </span>
            </div>
          ),
        )}
      </div>
      {lines.length > shown ? (
        <div className="border-t border-[var(--rule)] px-3 py-2">
          <SmallButton onClick={() => setShown((n) => n + 5 * STEP)}>{t("gal.showMore")}</SmallButton>
        </div>
      ) : null}
    </div>
  )
}
