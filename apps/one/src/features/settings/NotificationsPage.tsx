// Settings › Notifications: on or off for all my devices, what they show on a locked screen, which chats are muted, and
// where they arrive. What stands in the way (this device, the server) is said first, with the way out.
import { homeRowRef, homeRowTitle, rowTime } from "@nawah/client"
import { isMuted, MUTE_FOREVER } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Row, RowGroup, Section, Sheet, useToast } from "../../ui/index.ts"
import { useLayout } from "../../app/layout.ts"
import { useFolderActions } from "../folders/actions.ts"
import { ChatAvatar } from "../folders/parts.tsx"
import { momentWords } from "../statusRules/words.ts"
import { useMyStatus } from "../status/rows.tsx"
import { Note, Page, Steps, useOffline } from "./pieces.tsx"
import { loadPush, type Push, registerHere, savePush, stopDevice, usePush } from "./push.ts"
import { askPermission, openDeviceSettings, type Permission, permission } from "./pushDevice"
import { markSaved, useSaves } from "./save.ts"
import { useVisible } from "../../app/visible.ts"

/** This device's permission, asked again whenever the app comes back: it changes in the device's settings. */
const usePermission = () => {
  const [now, setNow] = useState<Permission | null>(null)
  const visible = useVisible()
  const check = () => permission().then(setNow, () => setNow("unsupported"))
  useEffect(() => {
    if (visible) void check()
  }, [visible])
  return [now, check] as const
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

const HowTo = ({ open, onClose, onCheck }: { open: boolean; onClose: () => void; onCheck: () => void }) => (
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
          if (openDeviceSettings) openDeviceSettings()
          else onCheck()
          onClose()
        }}
      >
        {t(openDeviceSettings ? "push.openPhone" : "push.checkAgain")}
      </Button>
    }
  >
    <Steps
      steps={(openDeviceSettings
        ? (["push.phone1", "push.phone2", "push.phone3"] as const)
        : (["push.web1", "push.web2", "push.web3"] as const)
      ).map((k) => t(k))}
    />
  </Sheet>
)

/** What keeps this device from getting any, and what to do about it. */
const Here = ({ state, on, check }: { state: Permission | null; on: boolean; check: () => Promise<void> }) => {
  const session = useSession()
  const [how, setHow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const offline = useOffline()
  if (state === null || on) return null
  const turnOn = async () => {
    setBusy(true)
    setFailed(false)
    const now = await askPermission().catch(() => "refused" as const)
    const done = now === "granted" && (await registerHere(session).catch(() => false))
    setBusy(false)
    if (done) markSaved()
    else if (now === "granted") setFailed(true)
    await check()
  }
  return (
    <>
      {state === "refused" ? (
        <Note
          icon="bellOff"
          title={t("push.refused")}
          warn
          action={
            <Button variant="main" onClick={() => setHow(true)}>
              {t("push.showHow")}
            </Button>
          }
        >
          {t("push.refusedText")}
        </Note>
      ) : state === "unsupported" ? (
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
      <HowTo open={how} onClose={() => setHow(false)} onCheck={() => void check()} />
    </>
  )
}

const Muted = () => {
  const { store } = useSessionState()
  const act = useFolderActions()
  const offline = useOffline()
  const now = Date.now()
  const rows = store.home.filter((r) => isMuted(r.mutedUntil, now))
  return (
    <Section title={t("set.muted")} hint={t("push.muteHow")}>
      <RowGroup>
        {rows.length === 0 ? (
          <Row icon="bellOff" label={t("push.noMuted")} />
        ) : (
          rows.map((row) => {
            const name = homeRowTitle(row)
            const until =
              row.mutedUntil === MUTE_FOREVER
                ? t("push.untilBack")
                : t("status.until", { time: momentWords(row.mutedUntil!, now) })
            return (
              <Row
                key={row.type === "group" ? row.group.id : row.conversation.id}
                lead={<ChatAvatar row={row} size={36} />}
                label={<bdi>{name}</bdi>}
                sub={row.type === "group" ? `${until}. ${t("push.mentionsArrive")}` : until}
                end={
                  <Button
                    aria-label={`${t("mute.unmute")} ${name}`}
                    disabled={offline}
                    onClick={() => void act.mute(homeRowRef(row), null)}
                  >
                    {t("mute.unmute")}
                  </Button>
                }
              />
            )
          })
        )}
      </RowGroup>
    </Section>
  )
}

const Devices = ({ push, on, state }: { push: Push; on: boolean; state: Permission | null }) => {
  const session = useSession()
  const toast = useToast()
  const offline = useOffline()
  const phone = useLayout().panes === 1
  const others = push.devices.filter((d) => !d.current)
  return (
    <Section title={t("push.where")} hint={others.length ? t("push.stopHint") : undefined}>
      <RowGroup>
        <Row
          icon={phone ? "mobile" : "laptop"}
          label={t("mySettings.thisDevice")}
          value={t(on ? "set.on" : state === "refused" ? "push.blocked" : "set.off")}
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
  const [state, check] = usePermission()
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
  const { settings, devices } = push
  const on = state === "granted" && devices.some((d) => d.current)
  return (
    <Page {...page}>
      <Here state={state} on={on} check={check} />
      <Section hint={dnd ? t("push.dndOn") : undefined}>
        <RowGroup>
          <Row
            icon="bell"
            label={t("set.push")}
            sub={t(on ? "set.pushAll" : "push.others")}
            on={settings.enabled}
            disabled={offline}
            onToggle={(enabled) => void save("enabled", () => savePush(session, { enabled }))}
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
                onToggle={(hideText) => void save("hide", () => savePush(session, { hideText }))}
                {...row("hide")}
              />
            </RowGroup>
          </Section>
          <Muted />
          <Devices push={push} on={on} state={state} />
        </>
      ) : null}
    </Page>
  )
}
