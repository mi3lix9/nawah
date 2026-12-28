// Settings › Signed-in devices: this one, the others with a way to sign each out, and my password.
import { rowTime } from "@nawah/client"
import type { SessionInfo } from "@nawah/contracts"
import { useState, useSyncExternalStore } from "react"
import { useLayout } from "../../app/layout.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Confirm, Row, RowGroup, Section, useToast } from "../../ui/index.ts"
import { useLoad } from "./load.ts"
import { Page, useOffline } from "./pieces.tsx"
import { markSaved } from "./save.ts"

const NONE: ReadonlyArray<SessionInfo> = []
const sessions = new WeakMap<Session, ReadonlyArray<SessionInfo>>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

/** My sessions again: on the page, and after a new password signed the others out. */
export const loadSessions = async (session: Session) => {
  sessions.set(session, await session.call("me.sessions", {}))
  for (const l of listeners) l()
}

const useSessions = () => {
  const session = useSession()
  return useSyncExternalStore(subscribe, () => sessions.get(session) ?? NONE)
}

const isPhone = (device: string | null) => /android|iphone|ios|phone/i.test(device ?? "")

export const DevicesPage = () => {
  const session = useSession()
  const toast = useToast()
  const offline = useOffline()
  const { state, retry } = useLoad("sessions", loadSessions)
  const list = useSessions()
  const phone = useLayout().panes === 1
  const [asked, setAsked] = useState<{ readonly id: SessionInfo["id"] | "all"; readonly name: string } | null>(null)
  const current = list.find((x) => x.current)
  const others = list.filter((x) => !x.current)
  const signedIn = (x: SessionInfo) => t("devices.signedIn", { time: rowTime(x.createdAt, Date.now()) })
  const end = (id: SessionInfo["id"] | "all") =>
    void (
      id === "all" ? session.call("me.revokeOtherSessions", {}) : session.call("me.revokeSession", { sessionId: id })
    )
      .then(() => loadSessions(session))
      .then(markSaved, (e: Error) => toast(e.message))
  return (
    <Page title={t("set.devices")} root state={state} onRetry={retry}>
      <RowGroup>
        <Row
          icon={phone ? "mobile" : "laptop"}
          label={t("mySettings.thisDevice")}
          {...(current ? { sub: `${current.device ?? t("mySettings.unknownDevice")} · ${signedIn(current)}` } : {})}
        />
      </RowGroup>
      {others.length ? (
        <Section title={t("devices.others")} hint={t("devices.unknownHint")}>
          <RowGroup>
            {others.map((x) => {
              const name = x.device ?? t("mySettings.unknownDevice")
              return (
                <Row
                  key={x.id}
                  icon={isPhone(x.device) ? "mobile" : "laptop"}
                  label={<bdi>{name}</bdi>}
                  sub={signedIn(x)}
                  end={
                    <Button
                      aria-label={`${t("common.signOut")} ${name}`}
                      disabled={offline}
                      onClick={() => setAsked({ id: x.id, name })}
                    >
                      {t("common.signOut")}
                    </Button>
                  }
                />
              )
            })}
            {others.length > 1 ? (
              <Row
                icon="shieldOff"
                tone="danger"
                label={t("devices.endAll")}
                flat
                disabled={offline}
                onClick={() => setAsked({ id: "all", name: "" })}
              />
            ) : null}
          </RowGroup>
        </Section>
      ) : null}
      <RowGroup>
        <Row
          icon="key"
          label={t("password.change")}
          disabled={offline}
          onClick={() => openSheet({ _tag: "ChangePassword" })}
        />
      </RowGroup>
      <Confirm
        open={asked !== null}
        onClose={() => setAsked(null)}
        title={asked?.id === "all" ? t("devices.endAllTitle") : t("devices.endTitle", { name: asked?.name ?? "" })}
        text={t(asked?.id === "all" ? "devices.endAllText" : "devices.endText")}
        action={t("common.signOut")}
        icon="logout"
        onConfirm={() => asked && end(asked.id)}
      />
    </Page>
  )
}
