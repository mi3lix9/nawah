// A Bot's questions to its owner: options to pick (one, or any), and an answer of one's own where the Bot takes it.
import { type AnswerDraft, pickAnswer, typeAnswer } from "@nawah/client"
import type { Question } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { haptic } from "../../../motion/index.ts"
import { cn } from "../../../ui/index.ts"
import { Tick } from "../../../ui/Check.tsx"
import { pressRow, ringInside } from "../../../ui/press.ts"
import { RADIOS, useRadios } from "../../../ui/radio.ts"

const Ask = ({
  q,
  given,
  busy,
  onGive,
}: {
  q: Question
  given: AnswerDraft[string]
  busy: boolean
  onGive: (d: NonNullable<AnswerDraft[string]>) => void
}) => {
  const values = q.options.map((o) => o.value ?? o.label)
  const pick = (value: string) => {
    haptic("select")
    onGive(pickAnswer(q, given, value))
  }
  const radio = useRadios(values, given?.picked[0] ?? null, pick)
  return (
    <div className="flex flex-col gap-1">
      <p dir="auto" className="m-0 text-name font-semibold wrap-anywhere">
        {q.question}
      </p>
      {q.multiSelect ? <p className="m-0 text-meta text-muted">{t("ask.any")}</p> : null}
      <div role={q.multiSelect ? "group" : RADIOS} aria-label={q.question} className="flex flex-col">
        {q.options.map((o, i) => {
          const on = given?.picked.includes(values[i]!) ?? false
          return (
            <button
              key={values[i]}
              {...(q.multiSelect
                ? {
                    type: "button" as const,
                    role: "checkbox" as const,
                    "aria-checked": on,
                    onClick: () => pick(values[i]!),
                  }
                : radio(i))}
              disabled={busy}
              className={cn(
                "flex min-h-12 w-full items-center gap-3 rounded-control px-2 py-1.5 text-start",
                pressRow,
                ringInside,
              )}
            >
              <Tick on={on} round={!q.multiSelect} />
              <span dir="auto" className="flex min-w-0 flex-1 flex-col wrap-anywhere">
                <span className="text-body">{o.label}</span>
                {o.description ? <span className="text-meta text-muted">{o.description}</span> : null}
              </span>
            </button>
          )
        })}
      </div>
      {q.allowCustomAnswer ? (
        <input
          aria-label={`${t("question.custom")}: ${q.question}`}
          placeholder={t("question.custom")}
          {...(given?.custom ? { dir: "auto" as const } : {})}
          disabled={busy}
          value={given?.custom ?? ""}
          onChange={(e) => onGive(typeAnswer(q, given, e.currentTarget.value))}
          className="h-12 w-full min-w-0 rounded-control border border-control bg-bubble px-4 text-body text-ink outline-none placeholder:text-muted placeholder:opacity-100 focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent"
        />
      ) : null}
    </div>
  )
}

export const Questions = ({
  questions,
  busy,
  draft,
  setDraft,
}: {
  questions: ReadonlyArray<Question>
  busy: boolean
  draft: AnswerDraft
  setDraft: (d: AnswerDraft) => void
}) => (
  <div className="flex flex-col gap-4">
    {questions.map((q) => (
      <Ask key={q.id} q={q} given={draft[q.id]} busy={busy} onGive={(d) => setDraft({ ...draft, [q.id]: d })} />
    ))}
  </div>
)
