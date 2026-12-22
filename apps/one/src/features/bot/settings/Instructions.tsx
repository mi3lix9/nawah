// Bot settings › Instructions: who it is and what it does (`Bot.soul`, `Bot.instructions`), read before every reply.
import { t } from "../../../i18n.ts"
import { RecipeField, type RecipeKey } from "../RecipeFields.tsx"
import { KeptNote, Page, PageHead, type PageProps } from "./parts.tsx"
import { useSaveBot, useSavedText } from "./save.ts"

const Field = ({ bot, field, rows }: Pick<PageProps, "bot"> & { field: RecipeKey; rows: number }) => {
  const save = useSaveBot(bot)
  const text = useSavedText({ key: `${bot.id}:${field}`, saved: bot[field], save: (v) => save({ [field]: v }) })
  return (
    <>
      <KeptNote field={text} />
      <RecipeField field={field} rows={rows} value={text.value} change={text.set} leave={() => void text.commit()} />
    </>
  )
}

export const Instructions = ({ bot, titleRef }: PageProps) => (
  <Page>
    <PageHead titleRef={titleRef} title={t("bs.instructions")} lead={t("bs.instructionsLead")} />
    <div className="flex flex-col gap-4">
      <Field bot={bot} field="soul" rows={4} />
      <Field bot={bot} field="instructions" rows={11} />
      {bot.recipeVersion > 0 ? (
        <p className="text-xs text-[var(--muted)]">{t("recipe.version", { version: bot.recipeVersion })}</p>
      ) : null}
    </div>
  </Page>
)
