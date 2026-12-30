// Settings › Notifications: on or off for all my devices, what they show on a locked screen, which chats are muted, and
// where they arrive. What stands in the way (this device, the server) is said first, with the way out.
import { homeRowTitle, mutedNow, ownLevels, type OwnNotify, roomLevel, rowTime } from "@nawah/client"
import { MUTE_FOREVER, type NotifyLevel } from "@nawah/contracts"
import { One } from "one"
import { useEffect, useState } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Choice, Icon, Row, RowGroup, Section, Sheet, useToast } from "../../ui/index.ts"
import { useLayout } from "../../app/layout.ts"
import { ChatAvatar } from "../folders/parts.tsx"
import { reloadGroup } from "../group/data.ts"
import { LEVELS } from "../shell/levels.ts"
import { saveLevel } from "../shell/saveLevel.ts"
import { momentWords } from "../statusRules/words.ts"
import { useMyStatus } from "../status/rows.tsx"
import { Note, Page, Steps, useOffline } from "./pieces.tsx"
import {
  checkHere,
  loadPush,
  type Push,
  type PushHere,
  savePush,
  stopDevice,
  turnOffHere,
  turnOnHere,
  useHere,
  usePush,
} from "./push.ts"
import { markSaved, useSaves } from "./save.ts"
import { useVisible } from "../../app/visible.ts"

const phone = process.env.ONE_PLATFORM !== "web"

/** This device, looked at again whenever the app comes back: the browser's settings change it. */
const useHereNow = () => {
  const visible = useVisible()
  useEffect(() => {
    if (visible) checkHere()
  }, [visible])
  return useHere()
}

/** How a notification looks on a locked screen. */
const LockScreen = ({ hidden }: { hidden: boolean }) => (
  <div
    role="img"
    aria-label={t(hidden ? "push.previewHidden" : "push.preview")}
    className="chat-wallpaper flex justify-center overflow-hidden rounded-card px-3 py-5"
  >
    <div className="flex w-full max-w-105 items-center gap-3 rounded-card bg-bubble p-3 text-sub leading-snug text-ink">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-accent text-accent-ink">
        <Icon name="chat" size={22} />
      </span>
      <span className="min-w-0 flex-1 wrap-anywhere">
        <b className="block font-semibold">{hidden ? "Nawah" : t("push.sampleName")}</b>
        {t(hidden ? "push.sampleHidden" : "push.sampleText")}
      </span>
      <span className="shrink-0 text-meta text-muted">{t("push.sampleNow")}</span>
    </div>
  </div>
)

const HowTo = ({ open, onClose }: { open: boolean; onClose: () => void }) => (
  <Sheet
    open={open}
    onCancel={onClose}
    label={t("push.howTitle")}
    title={t("push.howTitle")}
    className="md:max-w-110"
    foot={
      <Button
        variant="main"
        wide
        onClick={() => {
          checkHere()
          onClose()
        }}
      >
        {t("push.checkAgain")}
      </Button>
    }
  >
    <Steps steps={(["push.web1", "push.web2", "push.web3"] as const).map((k) => t(k))} />
  </Sheet>
)

/** What keeps this device from getting any, and what to do about it. */
const Here = ({ here }: { here: PushHere }) => {
  const session = useSession()
  const [how, setHow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const offline = useOffline()
  if (here === "on") return null
  const turnOn = async () => {
    setBusy(true)
    setFailed(false)
    const said = await turnOnHere(session)
    setBusy(false)
    if (said === "on") markSaved()
    else setFailed(said === "failed")
  }
  return (
    <>
      {here === "blocked" ? (
        <Note
          icon="bellOff"
          title={t("push.refused")}
          warn
          action={
            phone ? (
              <Button variant="main" onClick={() => void One.openSettings()}>
                {t("push.openPhone")}
              </Button>
            ) : (
              <Button variant="main" onClick={() => setHow(true)}>
                {t("push.showHow")}
              </Button>
            )
          }
        >
          {t(phone ? "push.refusedPhone" : "push.refusedText")}
        </Note>
      ) : here === "none" ? (
        <Note icon="bellOff" title={t("push.unsupported")}>
          {t(process.env.ONE_PLATFORM === "web" ? "push.unsupportedWeb" : "push.unsupportedApp")}
        </Note>
      ) : (
        <Note
          icon="bell"
          title={t("push.notHere")}
          action={
            <Button variant="main" busy={busy} disabled={offline} onClick={() => void turnOn()}>
              {t("push.turnOn")}
            </Button>
          }
        >
          {t("push.notHereText")}
          {failed ? (
            <span role="alert" className="block pt-1 text-danger">
              {t("push.failedHere")}
            </span>
          ) : null}
        </Note>
      )}
      <HowTo open={how} onClose={() => setHow(false)} />
    </>
  )
}

const refKey = (x: OwnNotify) => `${x.ref._tag}:${x.ref.id}`
const nameOf = (x: OwnNotify) => (x.room ? `${homeRowTitle(x.row)} › ${x.room.name ?? t("room")}` : homeRowTitle(x.row))

/** What holds for it: its own answer, else its Group's. */
const levelOf = ({ row, room, ref }: OwnNotify) =>
  room && row.type === "group"
    ? roomLevel(row.roomNotify.find((r) => r.conversationId === ref.id)?.level ?? null, row.level)
    : row.level

/** The Rooms' names are in their Groups: loads those that aren't. */
const useRoomNames = (list: ReadonlyArray<OwnNotify>) => {
  const session = useSession()
  const missing = [
    ...new Set(
      list.flatMap((x) => (x.room?.name === null && x.row.type === "group" ? [x.row.group.id as string] : [])),
    ),
  ].join(" ")
  useEffect(() => {
    for (const id of missing ? missing.split(" ") : []) void reloadGroup(session, id).catch(() => {})
  }, [session, missing])
}

/** What one chat tells me about; a Room can follow its Group. */
const LevelSheet = ({
  of,
  open,
  onClose,
  onPick,
}: {
  of: OwnNotify & { readonly value: NotifyLevel }
  open: boolean
  onClose: () => void
  onPick: (level: NotifyLevel | null) => void
}) => (
  <Sheet
    open={open}
    onCancel={onClose}
    label={`${t("set.levels")}: ${nameOf(of)}`}
    title={<bdi>{nameOf(of)}</bdi>}
    className="md:max-w-110"
  >
    <div className="px-2 pb-3">
      <Section title={t("set.levels")}>
        <Choice<NotifyLevel | "group">
          className="bg-field"
          label={t("set.levels")}
          value={of.value}
          options={[
            ...(of.room ? [{ value: "group" as const, label: t("level.group") }] : []),
            ...LEVELS.map((v) => ({
              value: v,
              label: t(`level.${v}`),
              ...(v === "all" ? {} : { sub: t(`level.${v}Sub`) }),
            })),
          ]}
          onPick={(v) => onPick(v === "group" || (v === "all" && !of.room) ? null : v)}
        />
      </Section>
    </div>
  </Sheet>
)

/** Every chat tells me about all messages, but for these: each can be changed here, or changed back. */
const Levels = () => {
  const session = useSession()
  const { store } = useSessionState()
  const offline = useOffline()
  const { save, row } = useSaves()
  const list = ownLevels(store)
  useRoomNames(list)
  const [picked, setPicked] = useState<(typeof list)[number] | null>(null)
  const [open, setOpen] = useState(false)
  const set = (x: OwnNotify, level: NotifyLevel | null) => void save(refKey(x), () => saveLevel(session, x.ref, level))
  return (
    <Section title={t("set.levels")} hint={t(list.length ? "level.hint" : "level.how")}>
      <RowGroup>
        {list.length === 0 ? <Row icon="chat" label={t("level.everywhere")} /> : null}
        {list.map((x) => (
          <Row
            key={refKey(x)}
            lead={<ChatAvatar row={x.row} size={36} />}
            label={<bdi>{nameOf(x)}</bdi>}
            sub={t(`level.${x.value}`)}
            flat
            disabled={offline}
            onClick={() => {
              setPicked(x)
              setOpen(true)
            }}
            end={
              <Button aria-label={`${t("level.back")}: ${nameOf(x)}`} disabled={offline} onClick={() => set(x, null)}>
                {t("level.back")}
              </Button>
            }
            {...row(refKey(x))}
          />
        ))}
      </RowGroup>
      {picked ? (
        <LevelSheet
          of={picked}
          open={open}
          onClose={() => setOpen(false)}
          onPick={(level) => {
            setOpen(false)
            set(picked, level)
          }}
        />
      ) : null}
    </Section>
  )
}

const Muted = () => {
  const session = useSession()
  const { store } = useSessionState()
  const offline = useOffline()
  const { save, row } = useSaves()
  const now = Date.now()
  const list = mutedNow(store, now)
  useRoomNames(list)
  return (
    <Section title={t("set.muted")} hint={t("push.muteHow")}>
      <RowGroup>
        {list.length === 0 ? <Row icon="bellOff" label={t("push.noMuted")} /> : null}
        {list.map((x) => {
          const until =
            x.value === MUTE_FOREVER ? t("push.untilBack") : t("status.until", { time: momentWords(x.value, now) })
          return (
            <Row
              key={refKey(x)}
              lead={<ChatAvatar row={x.row} size={36} />}
              label={<bdi>{nameOf(x)}</bdi>}
              sub={x.row.type === "group" && levelOf(x) !== "nothing" ? `${until}. ${t("push.mentionsArrive")}` : until}
              end={
                <Button
                  aria-label={`${t("mute.unmute")} ${nameOf(x)}`}
                  disabled={offline}
                  onClick={() => void save(refKey(x), () => session.call("chats.mute", { chat: x.ref, until: null }))}
                >
                  {t("mute.unmute")}
                </Button>
              }
              {...row(refKey(x))}
            />
          )
        })}
      </RowGroup>
    </Section>
  )
}

/** Not now, in the browser's own question, isn't a failure. */
const turnOn = async (session: Session) => {
  if ((await turnOnHere(session)) === "failed") throw new Error("this device wasn't signed up")
}

const Devices = ({ push, here }: { push: Push; here: PushHere }) => {
  const session = useSession()
  const toast = useToast()
  const offline = useOffline()
  const { save, row } = useSaves()
  const phone = useLayout().panes === 1
  const others = push.devices.filter((d) => !d.current)
  return (
    <Section title={t("push.where")} hint={others.length ? t("push.stopHint") : undefined}>
      <RowGroup>
        <Row
          icon={phone ? "mobile" : "laptop"}
          label={t("mySettings.thisDevice")}
          {...(here === "on" || here === "ask"
            ? {
                on: here === "on",
                disabled: offline,
                onToggle: (on: boolean) => void save("here", () => (on ? turnOn(session) : turnOffHere(session))),
              }
            : { value: t(here === "blocked" ? "push.blocked" : "set.off") })}
          {...row("here")}
        />
        {others.map((d) => {
          const name = d.name ?? t("mySettings.unknownDevice")
          return (
            <Row
              key={d.id}
              icon={d.kind === "web" ? "laptop" : "mobile"}
              label={<bdi>{name}</bdi>}
              sub={t("push.since", { time: rowTime(d.createdAt, Date.now()) })}
              end={
                <Button
                  aria-label={t("push.stopOn", { name })}
                  disabled={offline}
                  onClick={() => void stopDevice(session, d.id).then(markSaved, (e: Error) => toast(e.message))}
                >
                  {t("push.stop")}
                </Button>
              }
            />
          )
        })}
      </RowGroup>
    </Section>
  )
}

export const NotificationsPage = () => {
  const session = useSession()
  const { store } = useSessionState()
  const push = usePush()
  const here = useHereNow()
  const dnd = useMyStatus()?.dnd ?? false
  const { save, row } = useSaves()
  const offline = useOffline()
  const [asked, setAsked] = useState(false)
  // The app loads them as it starts; a failure waits for the next connection, or for Try again.
  const retry = () => {
    setAsked(true)
    void loadPush(session).finally(() => setAsked(false))
  }
  const page = { title: t("set.push"), root: true }
  if (push === "none")
    return (
      <Page {...page}>
        <Note
          icon="bellOff"
          title={t("push.none")}
          action={
            store.myServer.owner ? (
              <Button onClick={() => void navigate(settingsHref("server-settings"))}>{t("set.ownerTitle")}</Button>
            ) : null
          }
        >
          {t("push.noneText")}
        </Note>
        <Muted />
      </Page>
    )
  if (typeof push === "string")
    return (
      <Page {...page} state={asked ? "loading" : push} onRetry={retry}>
        {null}
      </Page>
    )
  const { settings } = push
  return (
    <Page {...page}>
      <Here here={here} />
      <Section hint={dnd ? t("push.dndOn") : undefined}>
        <RowGroup>
          <Row
            icon="bell"
            label={t("set.push")}
            sub={t(here === "on" ? "set.pushAll" : "push.others")}
            on={settings.enabled}
            disabled={offline}
            onToggle={(enabled) => void save("enabled", () => savePush(session, "enabled", enabled))}
            {...row("enabled")}
          />
        </RowGroup>
      </Section>
      {settings.enabled ? (
        <>
          <Section title={t("push.lock")}>
            <LockScreen hidden={settings.hideText} />
            <RowGroup>
              <Row
                icon="eye"
                label={t("set.hideText")}
                sub={t("push.hideSub")}
                on={settings.hideText}
                disabled={offline}
                onToggle={(hideText) => void save("hide", () => savePush(session, "hideText", hideText))}
                {...row("hide")}
              />
            </RowGroup>
          </Section>
          <Levels />
          <Muted />
          <Devices push={push} here={here} />
        </>
      ) : null}
    </Page>
  )
}
