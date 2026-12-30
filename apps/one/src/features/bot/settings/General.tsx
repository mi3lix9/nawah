// Bot settings › General: who it is for, where it runs, its photo and name, threads or one chat, guest mode, working or
// paused, when it replies in Groups, its model, and Delete. What its kind has no room for isn't there (./Kind.tsx says so).
import { TemplateNotice } from "../TemplateNotice.tsx"
import { type Bot, type GuestAccess, isBotLink, MAX_BOT_LINK, type ReplyIn } from "@nawah/contracts"
import { botHome, kindHas, modelKey } from "@nawah/client"
import { type ReactNode, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, cn, Confirm, Field, Icon, useToast } from "../../../ui/index.ts"
import { PhotoError, PhotoMenu } from "../../group/PhotoMenu.tsx"
import { ModelsNote, runSetting } from "../../new/BotFields.tsx"
import { loadMePage } from "../../settings/data.ts"
import { photoKey, pickPhoto, putPhoto } from "../../settings/photo.ts"
import { BotAvatar } from "../../shell/avatars.tsx"
import { AvatarPicker } from "../avatar/AvatarPicker.tsx"
import { Kind } from "./Kind.tsx"
import { useAskToOpen } from "./modes.tsx"
import {
  ComputerName,
  Heading,
  Hint,
  KeptNote,
  List,
  More,
  OthersUse,
  Page,
  PageHead,
  type PageProps,
  PickRow,
  PictureCards,
  rowClass,
  SmallButton,
  SwitchRow,
  TextButton,
  Words,
} from "./parts.tsx"
import { useSaveBot, useSavedText } from "./save.ts"

const line = "h-1.5 rounded-pill bg-rule-strong"
const dot = "h-2 w-2 shrink-0 rounded-pill"

/** Two chats side by side: its own, with the Bot in it; another, where it comes only when guest mode is on. */
const GuestArt = ({ on }: { on: boolean }) => {
  const chat = (inside: boolean, first: ReactNode, second: ReactNode) => (
    <span
      className={cn(
        "flex min-w-0 flex-1 flex-col justify-center gap-2.5 rounded-control border-[1.5px] px-2",
        inside ? "border-accent bg-bg" : "border-dashed border-rule-strong",
      )}
    >
      {first}
      {second}
    </span>
  )
  const row = (bot: boolean, width: string) => (
    <span className="flex items-center gap-1.5">
      <span className={cn(dot, "h-2.5 w-2.5", bot ? "bg-accent" : "bg-rule-strong")} />
      <span className={cn(line, width)} />
    </span>
  )
  const asks = (
    <span className="flex items-center gap-1.5">
      <span className={cn(dot, "h-2.5 w-2.5 bg-rule-strong")} />
      <span className="flex h-3.5 items-center rounded-pill bg-accent px-2 text-tiny leading-none font-bold text-accent-ink">
        @
      </span>
    </span>
  )
  return (
    <span className="flex flex-1 gap-2">
      {chat(true, row(true, "w-[55%]"), row(false, "w-[40%]"))}
      {on ? chat(true, asks, row(true, "w-[45%]")) : chat(false, row(false, "w-[50%]"), row(false, "w-[35%]"))}
    </span>
  )
}

const Name = ({ bot, save }: { bot: Bot; save: ReturnType<typeof useSaveBot> }) => {
  const field = useSavedText({
    key: `${bot.id}:name`,
    saved: bot.displayName,
    save: (displayName) => save({ displayName }),
    clean: (s) => s.trim() || null,
  })
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={t("new.name")}
        maxLength={60}
        value={field.value}
        onChange={field.set}
        onBlur={() => void field.commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") void field.commit()
        }}
      />
      <KeptNote field={field} />
    </div>
  )
}

/** One of its two links, saved when the field is left. Not one that isn't https: it stays to be put right. */
const LinkField = ({
  bot,
  what,
  save,
}: {
  bot: Bot
  what: "privacyUrl" | "websiteUrl"
  save: ReturnType<typeof useSaveBot>
}) => {
  const [bad, setBad] = useState(false)
  const field = useSavedText({
    key: `${bot.id}:${what}`,
    saved: bot[what] ?? "",
    save: async (text) => {
      const url = text.trim()
      const good = url === "" || isBotLink(url)
      setBad(!good)
      return good && (await save({ [what]: url === "" ? null : url }))
    },
  })
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={t(what === "privacyUrl" ? "consent.link.privacy" : "consent.link.website")}
        type="url"
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        dir="ltr"
        maxLength={MAX_BOT_LINK}
        placeholder="https://"
        value={field.value}
        hint={what === "privacyUrl" ? t("consent.link.privacyHint") : undefined}
        error={bad ? t("consent.link.bad") : null}
        onChange={(v) => {
          setBad(false)
          field.set(v)
        }}
        onBlur={() => void field.commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") void field.commit()
        }}
      />
      {bad ? null : <KeptNote field={field} />}
    </div>
  )
}

export const General = ({
  bot,
  titleRef,
  lastGuest,
}: PageProps & {
  /** Who might call it before guest mode was switched off, while Bot settings are open. */
  lastGuest: { current: GuestAccess }
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const save = useSaveBot(bot)
  const { guard, dialog } = useAskToOpen(bot.id)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const connectorId = bot.connectorId

  const setPhoto = (photo: { readonly contentType: "image/jpeg"; readonly data: string } | null) => {
    setPhotoError(null)
    void save({}, () =>
      session.call("bots.setPhoto", { botId: bot.id, photo }).then((next) => {
        if (photo) putPhoto(photoKey(next), `data:image/jpeg;base64,${photo.data}`)
        return next
      }),
    )
  }
  const pick = async () => {
    setPhotoError(null)
    const r = await pickPhoto().catch(() => ({ problem: "notImage" as const }))
    if (!r) return
    if ("problem" in r) setPhotoError(t(r.problem === "notImage" ? "wallpaperNotImage" : "wallpaperTooBig"))
    else setPhoto({ contentType: "image/jpeg", data: r.data })
  }
  const key = photoKey(bot)

  if (bot.guestAccess !== "off") lastGuest.current = bot.guestAccess
  const models = store.models[connectorId] ?? []
  const picked = models.find((x) => modelKey(x.selection) === modelKey(bot.model))
  const has = kindHas(bot.kind)
  const home = botHome(store, bot)
  const online = store.connectors.find((c) => c.id === connectorId)?.online ?? false

  const remove = () =>
    session.call("bots.delete", { botId: bot.id }).then(
      () => {
        openSheet(null)
        toast(t("botSettings.deleted"))
        void loadMePage(session).catch(() => {})
      },
      (e: Error) => toast(e.message),
    )

  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("bs.general")} lead={t("bs.generalLead")} />
      <div className="mb-4 empty:hidden">
        <TemplateNotice bot={bot} />
      </div>
      <div className="flex items-start gap-4">
        <PhotoMenu
          avatar={<BotAvatar bot={bot} size={72} live alt={t("groupPhoto", { name: bot.displayName })} />}
          pick={() => void pick()}
          choose={() => setChoosing(true)}
          view={key && !bot.avatar ? () => openSheet({ _tag: "PhotoView", key, name: bot.displayName }) : null}
          remove={bot.avatar ? () => void save({ avatar: null }) : key ? () => setPhoto(null) : null}
          {...(bot.avatar ? { removeLabel: t("ava.remove") } : {})}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Name bot={bot} save={save} />
          <TextButton open={choosing} onClick={() => setChoosing(!choosing)}>
            {t("bs.look")}
          </TextButton>
        </div>
      </div>
      {choosing ? (
        <div className="flex flex-col">
          <AvatarPicker value={bot.avatar} pick={(avatar) => void save({ avatar })} />
          <TextButton icon="camera" onClick={() => void pick()}>
            {t("newBot.photo")}
          </TextButton>
        </div>
      ) : null}
      {photoError ? <PhotoError reason={photoError} /> : null}

      <Heading>{t("bot.kind")}</Heading>
      <Kind bot={bot} />

      <Heading>{t("bs.runsOn")}</Heading>
      <List>
        <li className={rowClass}>
          <Icon name="laptop" size={22} className="text-ink-2" />
          <Words
            title={
              <>
                <ComputerName name={home.computer ?? t("bs.myComputer")} online={online} />
                {home.project === null ? null : (
                  <>
                    {" · "}
                    <span dir="auto">{home.project}</span>
                  </>
                )}
              </>
            }
            sub={t(online ? "bs.runsOnline" : "newBot.off")}
          />
          <SmallButton
            label={t("bs.moveTitle")}
            onClick={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "general", move: true })}
          >
            {t("bs.move")}
          </SmallButton>
        </li>
      </List>

      {has.guestMode ? (
        <>
          <Heading hint={t("bs.guestWhere")}>{t("bot.guestMode")}</Heading>
          <PictureCards
            label={t("bot.guestMode")}
            value={bot.guestAccess === "off" ? "off" : "on"}
            options={[
              { value: "off", title: t("bs.guestOff"), sub: t("bs.guestOffHint"), art: <GuestArt on={false} /> },
              { value: "on", title: t("bs.guestOn"), sub: t("bs.guestOnHint"), art: <GuestArt on /> },
            ]}
            pick={(v) => {
              if ((v === "on") !== (bot.guestAccess !== "off"))
                void save({ guestAccess: v === "on" ? lastGuest.current : "off" })
            }}
          />
          {bot.guestAccess !== "off" ? (
            <div className="mt-3">
              <List>
                <li>
                  <PickRow
                    title={t("bs.guestWho")}
                    value={bot.guestAccess}
                    options={[
                      { value: "contacts", label: t("access.guest.contacts") },
                      { value: "groups", label: t("bot.guestGroups") },
                      { value: "everyone", label: t("bot.guestEveryone") },
                    ]}
                    pick={(v) => void save({ guestAccess: v as GuestAccess })}
                  />
                </li>
              </List>
              <Hint>{t("bs.guestSees")}</Hint>
            </div>
          ) : null}
          <OthersUse bot={bot} />
        </>
      ) : null}

      <div className="mt-6">
        <List>
          <li>
            <SwitchRow
              title={t("bs.working")}
              sub={t("bs.workingHint")}
              on={!bot.paused}
              set={(on) => void save({ paused: !on })}
            />
          </li>
        </List>
      </div>
      <More title={t("bs.more")}>
        <List>
          {has.botChat ? (
            <li>
              <PickRow
                title={t("bs.itsChat")}
                sub={t("botChat.switchNote")}
                value={bot.chatMode}
                options={[
                  { value: "threads", label: t("bs.chatThreads") },
                  { value: "single", label: t("chat.one") },
                ]}
                pick={(chatMode) => void save({ chatMode: chatMode as Bot["chatMode"] })}
              />
            </li>
          ) : null}
          {bot.kind === "me" ? null : (
            <li>
              <PickRow
                title={t("new.replyWhen")}
                value={bot.replyIn}
                options={[
                  { value: "mention", label: t("new.replyMention") },
                  { value: "mention-or-reply", label: t("new.replyMentionOrReply") },
                ]}
                pick={(v) => void save({ replyIn: v as ReplyIn })}
              />
            </li>
          )}
          <li>
            <PickRow
              title={t("model.title")}
              value={picked ? modelKey(picked.selection) : "default"}
              options={[
                { value: "default", label: t("newBot.modelDefault") },
                ...models.map((x) => ({ value: modelKey(x.selection), label: `${x.label} · ${x.provider}` })),
              ]}
              pick={(v) => {
                // Another model's provider may do for others what this one always asked about.
                const patch = runSetting(store, connectorId, "model", v)
                guard({ bot: patch }, () => void save(patch))
              }}
            />
          </li>
        </List>
        <ModelsNote connectorId={connectorId} />
        {bot.model === null && bot.kind !== "me" && bot.aiCompany ? <Hint>{t("bot.pickModel")}</Hint> : null}
        <div className="mt-3">
          <List>
            <li>
              <SwitchRow
                title={t("bs.hideInT3")}
                sub={t("bs.hideInT3Hint")}
                on={bot.hideInT3}
                set={(on) => void save({ hideInT3: on })}
              />
            </li>
          </List>
        </div>
      </More>

      {bot.aiCompany ? (
        <>
          <Heading>{t("consent.link.title")}</Heading>
          <div className="flex flex-col gap-3">
            <LinkField bot={bot} what="privacyUrl" save={save} />
            <LinkField bot={bot} what="websiteUrl" save={save} />
          </div>
        </>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-2">
        <Button onClick={() => openSheet({ _tag: "ShareBotTemplate", botId: bot.id })}>
          <Icon name="share" size={18} />
          {t("bs.share")}
        </Button>
        <Button className="text-danger" onClick={() => setDeleting(true)}>
          <Icon name="trash" size={18} />
          {t("botSettings.delete")}
        </Button>
      </div>
      {dialog}
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t("bs.deleteAsk", { name: iso(bot.displayName) })}
        text={t("bs.deleteSure")}
        action={t("botSettings.delete")}
        icon="trash"
        onConfirm={() => void remove()}
      />
    </Page>
  )
}
