// A newer version of the template a Bot was made from (sheet `TemplateUpdate`): the differences by part, my own edits
// marked, and which parts to take. Nothing changes until I say so, and what I changed myself starts as "keep mine".
import { loadTemplateUpdate, suggestedParts, takeTemplateUpdate, triggerWords, type UpdateParts } from "@nawah/client"
import type { Bot, TemplateUpdate as Update, UpdateField } from "@nawah/contracts"
import { type ReactNode, useEffect, useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Skeleton, useToast } from "../../ui/index.ts"
import { usePageFocus, Window } from "../new/parts.tsx"
import { Tag } from "../new/Preview.tsx"
import { FileSection, Shown, TextChange } from "../new/TemplateText.tsx"
import { Heading, List, Note, NoRows, Page, PageHead, SmallButton, SwitchRow } from "./settings/parts.tsx"

export const TemplateUpdateSheet = ({ botId }: { botId: string }) => {
  const bot = useSessionState().store.bots.find((b) => b.bot.id === botId)?.bot
  return bot ? <Body key={bot.id} bot={bot} /> : null
}

const Part = ({
  title,
  edited,
  on,
  set,
  children,
}: {
  title: string
  edited: boolean
  on: boolean
  set: (on: boolean) => void
  children?: ReactNode
}) => (
  <section aria-label={title} className="mt-5 flex flex-col gap-2">
    <List>
      <li>
        <SwitchRow title={title} sub={t(on ? "upd.take" : "upd.keep")} on={on} set={set} />
      </li>
    </List>
    {edited ? (
      <p className="flex flex-wrap items-center gap-2 text-meta text-muted">
        <Tag tone="warn">{t("upd.edited")}</Tag>
        {t("upd.editedHint")}
      </p>
    ) : null}
    {children}
  </section>
)

const Body = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const toast = useToast()
  const titleRef = usePageFocus("update")
  /** undefined while it loads; null: the Bot has the newest. */
  const [update, setUpdate] = useState<Update | null | undefined>(undefined)
  const [parts, setParts] = useState<UpdateParts>({ fields: [], skills: [] })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = async () => {
    setError(null)
    try {
      const got = await session.run((call) => loadTemplateUpdate(call, bot.id))
      setUpdate(got)
      if (got) setParts(suggestedParts(got))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => void load(), [])

  const apply = async (chosen: UpdateParts) => {
    if (!update) return
    setBusy(true)
    try {
      session.update(await session.run((call) => takeTemplateUpdate(call, bot.id, update, chosen)))
      toast(t(chosen.fields.length + chosen.skills.length > 0 ? "upd.done" : "upd.skipped"))
      openSheet({ _tag: "BotSettings", botId: bot.id, tab: "general" })
    } catch (e) {
      const { message } = e as Error
      // It may be another version by now: show that one.
      await load()
      setError(message)
    }
    setBusy(false)
  }
  const field = (f: UpdateField) => ({
    on: parts.fields.includes(f),
    set: (on: boolean) => setParts((p) => ({ ...p, fields: on ? [...p.fields, f] : p.fields.filter((x) => x !== f) })),
  })
  const skill = (name: string) => ({
    on: parts.skills.includes(name),
    set: (on: boolean) =>
      setParts((p) => ({ ...p, skills: on ? [...p.skills, name] : p.skills.filter((x) => x !== name) })),
  })
  const picked = parts.fields.length + parts.skills.length
  const nothing: UpdateParts = { fields: [], skills: [] }

  return (
    <Window
      title={t("upd.title")}
      back={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "general" })}
      place="update"
    >
      <Page
        footer={
          update ? (
            <>
              <Button
                variant="main"

                disabled={busy || picked === 0}
                onClick={() => void apply(parts)}
              >
                {t("upd.apply", { count: picked })}
              </Button>
              <Button disabled={busy} onClick={() => void apply(nothing)}>
                {t("upd.skip")}
              </Button>
            </>
          ) : undefined
        }
      >
        <PageHead titleRef={titleRef} title={t("upd.head", { name: iso(bot.displayName) })} lead={t("upd.lead")} />
        {error && update !== undefined ? (
          <div role="alert" className="mb-3">
            <Note>
              <span dir="auto">{error}</span>
            </Note>
          </div>
        ) : null}
        {update === undefined ? (
          error ? (
            <Note action={<SmallButton onClick={() => void load()}>{t("bs.retry")}</SmallButton>}>
              {t("bs.loadFailed")} <span dir="auto">{error}</span>
            </Note>
          ) : (
            <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-3">
              <Skeleton className="h-12 rounded-card" />
              <Skeleton className="h-40 rounded-card" />
            </div>
          )
        ) : update === null ? (
          <NoRows load={null} empty={t("upd.none")} />
        ) : (
          <div className="flex flex-col [&>section:first-child]:mt-0">
            {update.texts.map((x) => (
              <Part key={x.field} title={t(`share.part.${x.field}`)} edited={x.edited} {...field(x.field)}>
                {x.field === "chatMode" ? (
                  <p className="text-meta">{t(x.to === "single" ? "botChat.single" : "botChat.threads")}</p>
                ) : (
                  <TextChange label={t(`share.part.${x.field}`)} from={x.now} to={x.to ?? ""} />
                )}
              </Part>
            ))}
            {update.photo ? <Part title={t("share.part.photo")} edited={false} {...field("photo")} /> : null}
            {update.skills.map((x) => (
              <Part
                key={x.name}
                title={t(`upd.skill.${x.change}`, { name: iso(x.name) })}
                edited={x.edited}
                {...skill(x.name)}
              >
                {x.files.map((file, i) => (
                  <FileSection key={file.path} path={file.path} open={i === 0}>
                    <TextChange label={file.path} from={file.from ?? ""} to={file.to ?? ""} />
                  </FileSection>
                ))}
              </Part>
            ))}
            {update.automations.length > 0 ? (
              <Part
                title={t("share.part.automations")}
                edited={update.automations.some((a) => a.edited)}
                {...field("automations")}
              >
                {update.automations.map((a, i) => (
                  <div key={i} className="flex flex-col gap-1 text-meta">
                    <p>
                      <span className="font-semibold" dir="auto">
                        <Shown text={a.automation.name} />
                      </span>{" "}
                      <span className="text-muted">
                        {t(`upd.auto.${a.change}`)} · {triggerWords(a.automation.when)}
                      </span>
                    </p>
                    {a.change === "removed" ? null : (
                      <TextChange label={a.automation.name} from="" to={a.automation.prompt} />
                    )}
                  </div>
                ))}
              </Part>
            ) : null}
            {update.connect ? (
              <>
                <Heading>{t("gal.needs")}</Heading>
                {update.connect.length === 0 ? (
                  <p className="text-meta text-muted">{t("upd.needsNothing")}</p>
                ) : (
                  update.connect.map((c, i) => (
                    <p key={i} dir="auto" className="text-meta">
                      <Shown text={`${c.name}: ${c.why}`} />
                    </p>
                  ))
                )}
              </>
            ) : null}
          </div>
        )}
      </Page>
    </Window>
  )
}
