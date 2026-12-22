// A Bot's personality and instructions as two Markdown fields: New Bot, and Bot settings › Instructions.
import { MAX_INSTRUCTIONS, MAX_SOUL } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { t } from "../../i18n.ts"
import { cn, Textarea } from "../../ui/index.ts"

export type RecipeKey = "soul" | "instructions"
const MAX: Record<RecipeKey, number> = { soul: MAX_SOUL, instructions: MAX_INSTRUCTIONS }

/** Its count shows only near the limit. */
export const RecipeField = ({
  field,
  value,
  change,
  leave,
  rows,
}: {
  field: RecipeKey
  value: string
  change: (value: string) => void
  leave?: () => void
  rows: number
}) => {
  const max = MAX[field]
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{t(`recipe.${field}`)}</span>
      <Textarea
        rows={rows}
        dir="auto"
        maxLength={max}
        className="resize-y leading-relaxed"
        value={value}
        onChange={(e) => change(e.currentTarget.value)}
        onBlur={() => leave?.()}
      />
      <span className="flex items-baseline justify-between gap-2 text-[12.5px] text-[var(--muted)]">
        {t(`recipe.${field}Hint`)}
        {value.length > max * 0.9 ? (
          <span className={cn("tabular-nums", value.length >= max && "text-[var(--danger)]")}>
            {t("recipe.chars", { count: formatNumber(value.length), max: formatNumber(max) })}
          </span>
        ) : null}
      </span>
    </label>
  )
}

export const RecipeFields = ({
  soul,
  instructions,
  change,
}: {
  soul: string
  instructions: string
  change: (field: RecipeKey, value: string) => void
}) => (
  <div className="flex flex-col gap-4">
    <RecipeField field="soul" rows={3} value={soul} change={(v) => change("soul", v)} />
    <RecipeField field="instructions" rows={3} value={instructions} change={(v) => change("instructions", v)} />
  </div>
)
