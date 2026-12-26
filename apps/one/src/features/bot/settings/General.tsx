// Bot settings › General: who it is for, where it runs, its photo and name, threads or one chat, guest mode, working or
// paused, when it replies in Groups, its model, and Delete. What its kind has no room for isn't there (./Kind.tsx says so).
import { TemplateNotice } from "../TemplateNotice.tsx"
import type { Bot, GuestAccess, ReplyIn } from "@nawah/contracts"
import { botHome, kindHas, modelKey } from "@nawah/client"
import { type ReactNode, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { AlertDialog, Button, cn, Icon, Input, useToast } from "../../../ui/index.ts"
import { PhotoError, PhotoMenu } from "../../group/PhotoMenu.tsx"
import { runSetting } from "../../new/BotFields.tsx"
import { loadMePage } from "../../settings/data.ts"
import { photoKey, pickPhoto, putPhoto } from "../../settings/photo.ts"
import { BotAvatar } from "../../shell/avatars.tsx"
import { AvatarPicker } from "../avatar/AvatarPicker.tsx"
import { Kind } from "./Kind.tsx"
import { useAskToOpen } from "./modes.tsx"
import {
  ComputerName,
  KeptNote,
  Heading,
  List,
  Page,
  PageHead,
  type PageProps,
  PickRow,
  PictureCards,
  rowClass,
  SmallButton,
  SwitchRow,
  Tile,
  Words,
} from "./parts.tsx"
import { useSaveBot, useSavedText } from "./save.ts"

const line = "h-1.5 rounded-full bg-[var(--rule-strong)]"
const dot = "h-2 w-2 shrink-0 rounded-full"

/** A list of threads. */
const ThreadsArt = (
  <span className="flex flex-1 flex-col justify-center gap-2.5">
    {[70, 52, 62].map((width, i) => (
      <span key={width} className="flex items-center gap-1.5">
        <span className={cn(dot, i === 0 ? "bg-[var(--accent)]" : "bg-[var(--rule-strong)]")} />
        <span className={line} style={{ width: `${width}%` }} />
      </span>
    ))}
  </span>
)

/** One run of bubbles. */
const SingleArt = (
  <span className="flex flex-1 flex-col justify-center gap-1.5">
    <span className="ms-auto h-3 w-[45%] rounded-full bg-[var(--accent)]" />
    <span className="h-3 w-[60%] rounded-full bg-[var(--rule-strong)]" />
    <span className="ms-auto h-3 w-[35%] rounded-full bg-[var(--accent)]" />
  </span>
)

/** Two chats side by side: its own, with the Bot in it; another, where it comes only when guest mode is on. */
const GuestArt = ({ on }: { on: boolean }) => {
  const chat = (inside: boolean, first: ReactNode, second: ReactNode) => (
    <span
      className={cn(
        "flex min-w-0 flex-1 flex-col justify-center gap-2.5 rounded-md border-[1.5px] px-2",
        inside ? "border-[var(--accent)] bg-[var(--bg)]" : "border-dashed border-[var(--rule-strong)]",
      )}
    >
      {first}
      {second}
    </span>
  )
  const row = (bot: boolean, width: string) => (
    <span className="flex items-center gap-1.5">
      <span className={cn(dot, "h-2.5 w-2.5", bot ? "bg-[var(--accent)]" : "bg-[var(--rule-strong)]")} />
      <span className={cn(line, width)} />
    </span>
  )
  const asks = (
    <span className="flex items-center gap-1.5">
      <span className={cn(dot, "h-2.5 w-2.5 bg-[var(--rule-strong)]")} />
      <span className="flex h-3.5 items-center rounded-full bg-[var(--accent)] px-2 text-[10px] leading-none font-bold text-[var(--accent-ink)]">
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
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <Input
        aria-label={t("new.name")}
        maxLength={60}
        dir="auto"
        className="max-md:h-11"
        value={field.value}
        onChange={(e) => field.set(e.currentTarget.value)}
        onBlur={() => void field.commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") void field.commit()
        }}
      />
      <KeptNote field={field} />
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
      <PageHead
        titleRef={titleRef}
        title={t("bs.general")}
        lead={t("bs.generalLead")}
        action={
          <Button
            variant="secondary"
            className="max-md:h-11"
            onClick={() => openSheet({ _tag: "ShareBotTemplate", botId: bot.id })}
          >
            <Icon name="share" size={15} />
            {t("bs.share")}
          </Button>
        }
      />
      <div className="mb-5 empty:hidden">
        <TemplateNotice bot={bot} />
      </div>
      <h4 className="mb-2 text-sm font-semibold">{t("bot.kind")}</h4>
      <Kind bot={bot} />

      <Heading>{t("bs.runsOn")}</Heading>
      <List>
        <li className={cn(rowClass, "flex-wrap")}>
          <Tile icon="laptop" />
          <Words
            title={
              <>
                <ComputerName name={home.computer ?? t("bs.myComputer")} online={online} />
                {" · "}
                {home.project === null ? t("bs.ownFolder") : <span dir="auto">{home.project}</span>}
              </>
            }
            sub={t(online ? "bs.runsOnline" : "bs.offline")}
          />
          <SmallButton
            label={t("bs.moveTitle")}
            onClick={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "general", move: true })}
          >
            {t("bs.move")}
          </SmallButton>
        </li>
      </List>
      <p className="mt-2 px-1 text-[12.5px] text-[var(--muted)]">{t("bs.moveNote")}</p>

      <Heading>{t("bs.nameAndPhoto")}</Heading>
      <div className="flex items-center gap-3">
        <PhotoMenu
          avatar={<BotAvatar bot={bot} size={60} live alt={t("groupPhoto", { name: bot.displayName })} />}
          pick={() => void pick()}
          choose={() => setChoosing(true)}
          view={key && !bot.avatar ? () => openSheet({ _tag: "PhotoView", key, name: bot.displayName }) : null}
          remove={bot.avatar ? () => void save({ avatar: null }) : key ? () => setPhoto(null) : null}
          {...(bot.avatar ? { removeLabel: t("ava.remove") } : {})}
        />
        <Name bot={bot} save={save} />
      </div>
      {choosing ? (
        <div className="mt-3">
          <AvatarPicker value={bot.avatar} pick={(avatar) => void save({ avatar })} />
        </div>
      ) : null}
      {photoError ? (
        <div className="mt-3">
          <PhotoError reason={photoError} />
        </div>
      ) : null}

      {has.botChat ? (
        <>
          <Heading>{t("botChat.mode")}</Heading>
          <PictureCards
            label={t("botChat.mode")}
            value={bot.chatMode}
            options={[
              { value: "threads", title: t("botChat.threads"), sub: t("botChat.threadsHint"), art: ThreadsArt },
              { value: "single", title: t("botChat.single"), sub: t("botChat.singleHint"), art: SingleArt },
            ]}
            pick={(chatMode) => void save({ chatMode })}
          />
          <p className="mt-2 text-[12.5px] text-[var(--muted)]">{t("botChat.switchNote")}</p>
        </>
      ) : null}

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
            <div className="mt-2.5">
              <List>
                <li>
                  <PickRow
                    title={t("bs.guestWho")}
                    sub={t("bs.guestSees")}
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
            </div>
          ) : null}
        </>
      ) : null}

      <Heading>{t("bs.replies")}</Heading>
      <List>
        <li>
          <SwitchRow
            title={t("bs.working")}
            sub={t("bs.workingHint")}
            on={!bot.paused}
            set={(on) => void save({ paused: !on })}
          />
        </li>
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
              { value: "default", label: t("model.projectDefault") },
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

      <Button variant="danger" className="mt-6 self-start max-md:h-11" onClick={() => setDeleting(true)}>
        <Icon name="trash" size={15} />
        {t("botSettings.delete")}
      </Button>
      {dialog}
      <AlertDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t("bs.deleteAsk", { name: iso(bot.displayName) })}
        description={t("bs.deleteSure")}
        confirmLabel={t("botSettings.delete")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => void remove()}
      />
    </Page>
  )
}
