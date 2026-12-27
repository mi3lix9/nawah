// My account: what changes during a day, from any screen. My status, Do not disturb, notifications and the theme, each in
// one press; everything else is in Settings. My photo opens it over a list, the chat's own menu inside a chat.
import { type ClearAfter, isWorkspace, storiesOn } from "@nawah/client"
import { useRef } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { openSheet } from "../../app/ui.ts"
import { type AllKey, iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, IconButton, Menu, press, Row, RowGroup, Section, Sheet, useToast } from "../../ui/index.ts"
import { PersonAvatar } from "../shell/avatars.tsx"
import { useStatusActions } from "../status/actions.ts"
import { openComposer } from "../stories/data.ts"
import { DndRow, endWords, useMyStatus } from "../status/rows.tsx"
import { ChipButton, useOffline } from "./pieces.tsx"
import { pushWord } from "./now.ts"
import { savePush, useHere, usePush } from "./push.ts"
import { ModeChoice, ThemeRow } from "./theme/parts.tsx"

/** `opener`: what was pressed. */
export const openAccount = (opener?: unknown) => openSheet({ _tag: "Account", opener })

const QUICK: ReadonlyArray<{ emoji: string; text: AllKey; clearAfter: ClearAfter; long?: AllKey }> = [
  { emoji: "🗓️", text: "statusMeeting", clearAfter: "1h", long: "status.for1h" },
  { emoji: "🍽️", text: "status.lunch", clearAfter: "30m", long: "status.for30m" },
  { emoji: "🚗", text: "status.driving", clearAfter: "30m", long: "status.for30m" },
  { emoji: "🏖️", text: "status.away", clearAfter: "today" },
]

export const AccountSheet = ({ open, onClose, opener }: { open: boolean; onClose: () => void; opener: unknown }) => {
  const { store } = useSessionState()
  const me = store.me?.person
  const status = useMyStatus()
  const actions = useStatusActions()
  const offline = useOffline()
  if (!me || !status) return null
  const custom = status.custom
  const go = (href: string) => {
    onClose()
    void navigate(href)
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("account.title")}
      anchor={opener}
      align="start"
      title={
        <span className="flex items-center gap-3">
          <PersonAvatar person={me} size={40} dot={status.dnd ? "dnd" : status.presence} />
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block">
              {me.displayName}
            </span>
            <span className="block text-meta font-normal text-muted">{iso(`@${me.handle}`)}</span>
          </span>
        </span>
      }
    >
      <div className="flex flex-col gap-1 px-2 pb-3">
        <Section title={custom ? `${t("me.status")} · ${custom.text ?? custom.emoji ?? ""}` : t("me.status")}>
          <div className="flex flex-wrap gap-2 px-2">
            {QUICK.map((q) => {
              const on = custom?.emoji === q.emoji && custom.text === t(q.text)
              return (
                <ChipButton
                  key={q.text}
                  on={on}
                  disabled={offline}
                  onClick={() =>
                    void (on
                      ? actions.clear()
                      : actions.save({ emoji: q.emoji, text: t(q.text), clearAfter: q.clearAfter, dnd: false }))
                  }
                >
                  {q.emoji} {t(q.text)}
                  {q.long ? ` · ${t(q.long)}` : ""}
                </ChipButton>
              )
            })}
            <ChipButton accent onClick={() => openSheet({ _tag: "Status" })}>
              {t("status.own")}
            </ChipButton>
          </div>
          {custom ? (
            <RowGroup className="bg-field">
              <Row
                icon="close"
                label={t("clearStatus")}
                sub={endWords(custom)}
                flat
                disabled={offline}
                onClick={() => void actions.clear()}
              />
            </RowGroup>
          ) : null}
        </Section>
        <RowGroup className="bg-field">
          <DndRow />
          <PushRow />
        </RowGroup>
        <Section title={t("set.theme")}>
          <ModeChoice />
          <ThemeRow />
        </Section>
        <RowGroup className="bg-field">
          {/* The Story row folds away in a short window and as the list scrolls: this is always here. */}
          {storiesOn(store) ? <Row icon="camera" label={t("story.mine")} onClick={() => openComposer()} /> : null}
          {/* A company's people come by its own invite. */}
          {isWorkspace(store) ? null : (
            <Row
              icon="userPlus"
              label={t("invite.row")}
              sub={t("invite.rowSub")}
              onClick={() => openSheet({ _tag: "MyInvite" })}
            />
          )}
          <Row icon="user" label={t("account.profile")} onClick={() => go(settingsHref("profile"))} />
          <Row icon="gear" label={t("account.all")} onClick={() => go(settingsHref())} />
        </RowGroup>
      </div>
    </Sheet>
  )
}

/** Notifications on all my devices, in one press. */
const PushRow = () => {
  const push = usePush()
  const here = useHere()
  const session = useSession()
  const toast = useToast()
  const offline = useOffline()
  return typeof push === "string" ? (
    <Row icon="bell" label={t("set.push")} value={pushWord(push, here)} />
  ) : (
    <Row
      icon="bell"
      label={t("set.push")}
      sub={t(here === "on" ? "set.pushAll" : "push.others")}
      on={push.settings.enabled}
      disabled={offline}
      onToggle={(enabled) => void savePush(session, "enabled", enabled).catch(() => toast(t("set.notSaved")))}
    />
  )
}

/** My photo at the top of every list. */
export const MyPhotoButton = () => {
  const me = useSessionState().store.me?.person
  const status = useMyStatus()
  const el = useRef<HTMLButtonElement>(null)
  if (!me || !status) return null
  return (
    <button
      ref={el}
      type="button"
      aria-haspopup="dialog"
      className={cn("flex h-hit w-hit shrink-0 items-center justify-center rounded-pill", press)}
      onClick={() => openAccount(el.current)}
    >
      <span className="sr-only">
        {t("account.title")}
        {status.dnd ? `, ${t("presence.dnd")}` : ""}
      </span>
      <PersonAvatar person={me} size={36} dot={status.dnd ? "dnd" : status.presence} />
    </button>
  )
}

/** More, in a Bot chat's top bar, which has no menu of its own: My account is there, where my photo isn't on screen. */
export const ChatMoreButton = () => {
  const { listShown } = useShell()
  const el = useRef<HTMLSpanElement>(null)
  if (listShown) return null
  return (
    <span ref={el} className="flex shrink-0">
      <Menu
        label={t("set.more")}
        align="end"
        items={[{ value: "account", label: t("account.title"), icon: "user" }]}
        onPick={() => openAccount(el.current)}
        trigger={<IconButton label={t("set.more")} icon="more" />}
      />
    </span>
  )
}
