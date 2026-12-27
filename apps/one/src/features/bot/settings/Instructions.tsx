// Bot settings › Instructions: what it does and who it is (`Bot.instructions`, `Bot.soul`), read before every answer.
import { MAX_INSTRUCTIONS, MAX_SOUL } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { Hint, KeptNote, Page, PageHead, type PageProps, TextArea } from "./parts.tsx"
import { useSaveBot, useSavedText } from "./save.ts"

const MAX = { soul: MAX_SOUL, instructions: MAX_INSTRUCTIONS }

const Text = ({ bot, field, rows }: Pick<PageProps, "bot"> & { field: keyof typeof MAX; rows: number }) => {
  const save = useSaveBot(bot)
  const text = useSavedText({ key: `${bot.id}:${field}`, saved: bot[field], save: (v) => save({ [field]: v }) })
  return (
    <div className="flex flex-col gap-2">
      <TextArea
        label={t(`recipe.${field}`)}
        hint={t(`recipe.${field}Hint`)}
        rows={rows}
        max={MAX[field]}
        value={text.value}
        onChange={text.set}
        onBlur={() => void text.commit()}
      />
      <KeptNote field={text} />
    </div>
  )
}

export const Instructions = ({ bot, titleRef }: PageProps) => (
  <Page>
    <PageHead titleRef={titleRef} title={t("bs.instructions")} lead={t("bs.instructionsLead")} />
    <div className="flex flex-col gap-6">
      <Text bot={bot} field="instructions" rows={8} />
      <Text bot={bot} field="soul" rows={3} />
    </div>
    <Hint>
      {t("bs.savedOnLeave")}
      {bot.recipeVersion > 0 ? ` ${t("recipe.version", { version: bot.recipeVersion })}` : null}
    </Hint>
  </Page>
)
