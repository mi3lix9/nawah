// Bot settings → Notes: the Bot's long-term memory (Markdown). The Bot writes it with notes_write; the owner can
// read and edit it here.
import { withNotes } from "@nawah/client"
import { type Bot, MAX_NOTES_LENGTH } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Textarea, useToast } from "../../ui/index.ts"
import { loadNotes, useLoad } from "./data.ts"
import { SectionTitle } from "./parts.tsx"

export const NotesTab = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  useLoad(bot.id, loadNotes)
  const saved = store.agentNotes[bot.id]
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    if (saved !== undefined && text === null) setText(saved)
  }, [saved, text])
  return (
    <div className="flex flex-col gap-3 p-5">
      <SectionTitle title={t("ag.notes")} hint={t("ag.notesHint", { name: bot.displayName })} />
      {text === null ? (
        <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p>
      ) : (
        <>
          <Textarea
            dir="auto"
            rows={12}
            maxLength={MAX_NOTES_LENGTH}
            aria-label={t("ag.notes")}
            placeholder={t("ag.notesPlaceholder")}
            className="font-mono text-[13px] leading-relaxed"
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[var(--muted)] tabular-nums">{`${text.length} / ${MAX_NOTES_LENGTH}`}</span>
            <Button
              variant="primary"
              className="h-8 px-3 text-xs"
              disabled={text === saved}
              onClick={() =>
                session.call("agents.setNotes", { botId: bot.id, notes: text }).then(
                  () => {
                    session.update((s) => withNotes(s, bot.id, text))
                    toast(t("ag.notesSaved"))
                  },
                  (e: Error) => toast(e.message),
                )
              }
            >
              {t("common.save")}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
