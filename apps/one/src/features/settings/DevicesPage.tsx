// Settings › Signed-in devices: this one, the others with a way to sign each out, and my password.
import { rowTime } from "@nawah/client"
import type { SessionInfo } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useLayout } from "../../app/layout.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Confirm, Row, RowGroup, Section, useToast } from "../../ui/index.ts"
import { useLoad } from "./load.ts"
import { Page, useOffline } from "./pieces.tsx"
import { markSaved } from "./save.ts"

let sessions: { readonly of: Session; readonly list: ReadonlyArray<SessionInfo> } | null = null
const listeners = new Set<() => void>()

/** My sessions again: on the page, and after a new password signed the others out. */
export const loadSessions = async (session: Session) => {
  sessions = { of: session, list: await session.call("me.sessions", {}) }
  for (const l of listeners) l()
}

const useSessions = () => {
  const session = useSession()
  const [, redraw] = useState(0)
  useEffect(() => {
    const l = () => redraw((n) => n + 1)
    listeners.add(l)
    return () => void listeners.delete(l)
  }, [])
  return sessions?.of === session ? sessions.list : []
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
                      aria-label={t("mySettings.signOutDevice", { device: name })}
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
        text={t("devices.endText")}
        action={t("common.signOut")}
        onConfirm={() => asked && end(asked.id)}
      />
    </Page>
  )
}
