// Settings › Server: which server this is and, where the app lets me choose, another one. Its owner also sees what they set
// on it: read only, with how to change each.
import { isWorkspace } from "@nawah/client"
import type { ServerInfo } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { One } from "one"
import { useState } from "react"
import { settingsHref } from "../../app/nav.ts"
import { type AllKey, iso, t } from "../../i18n.ts"
import { useAuth, useSessionState } from "../../session/provider.tsx"
import { hostOf } from "../../session/server.ts"
import { Button, type IconName, Row, RowGroup, Section, Sheet, useToast } from "../../ui/index.ts"
import { ServerSheet, serverLabel } from "../auth/ServerSheet.tsx"
import { Lead, Page, Steps } from "./pieces.tsx"
import { usePush } from "./push.ts"

export const ServerPage = () => {
  const { server, pickable } = useAuth()
  const { store } = useSessionState()
  const [open, setOpen] = useState(false)
  const company = isWorkspace(store)
  return (
    <Page title={t(company ? "set.company" : "set.server")} root>
      <Lead>{t("server.what")}</Lead>
      <RowGroup>
        <Row
          icon="server"
          label={<bdi>{store.server.name ?? serverLabel(server)}</bdi>}
          {...(server?.kind === "real" ? { sub: iso(hostOf(server.url)) } : { sub: t("server.demoAbout") })}
          value={t("server.here")}
        />
        {store.reports?.reviewer ? (
          <Row
            icon="flag"
            label={t("report.screen")}
            value={store.reports.waiting === 0 ? "" : formatNumber(store.reports.waiting)}
            href={settingsHref("reports")}
          />
        ) : null}
        {store.myServer.owner ? (
          <Row
            icon="gear"
            label={t("set.ownerTitle")}
            sub={t("server.youRun")}
            href={settingsHref("server-settings")}
          />
        ) : null}
      </RowGroup>
      {company ? <p className="m-0 px-3 text-meta wrap-anywhere text-muted">{t("server.companyLeave")}</p> : null}
      {pickable ? (
        <RowGroup>
          <Row icon="globe" label={t("server.another")} sub={t("server.signsOutHere")} onClick={() => setOpen(true)} />
        </RowGroup>
      ) : null}
      {pickable ? <ServerSheet open={open} onClose={() => setOpen(false)} /> : null}
    </Page>
  )
}

interface Setting {
  readonly icon: IconName
  readonly label: AllKey
  readonly env: string
  readonly now: string
}

const onOff = (on: boolean) => t(on ? "set.on" : "set.off")

/** What the server says of itself, in the words people use. What it doesn't tell (how long a sign-in lasts) isn't here. */
const settingsOf = ({ rules: r, name, operator, contact }: ServerInfo, push: boolean | null) => {
  const s = (icon: IconName, label: AllKey, env: string, now: string): Setting => ({ icon, label, env, now })
  const list: ReadonlyArray<readonly [AllKey, ReadonlyArray<Setting>]> = [
    [
      "own.in",
      [
        s("users", "own.signUp", "NAWAH_SIGN_UP", t(`own.signUp.${r.signUp}`)),
        s("globe", "own.domains", "NAWAH_EMAIL_DOMAINS", r.emailDomains.join(", ") || t("own.any")),
      ],
    ],
    [
      "own.policies",
      [
        s("user", "own.operator", "NAWAH_OPERATOR", operator ?? t("own.unset")),
        s("info", "own.contact", "NAWAH_CONTACT_EMAIL", contact ?? t("own.unset")),
      ],
    ],
    [
      "own.can",
      [
        s(
          "users",
          "own.groups",
          "NAWAH_CREATE_GROUPS",
          t(`own.who.${r.adminsCreateGroups && r.createGroups === "owner" ? "admins" : r.createGroups}`),
        ),
        s("megaphone", "own.channels", "NAWAH_CHANNELS", onOff(r.channels)),
        s("camera", "story.settingsTitle", "NAWAH_STORIES", onOff(r.stories)),
      ],
    ],
    [
      "set.bots",
      [
        s("bot", "own.bots", "NAWAH_CREATE_BOTS", t(`own.who.${r.createBots}`)),
        s("shield", "own.access", "NAWAH_BOT_MAX_ACCESS", t(`own.access.${r.botMaxAccess}`)),
        s("file", "own.summaries", "NAWAH_SUMMARIES", t(`own.summaries.${r.summaries}`)),
        s("link", "own.connections", "NAWAH_CONNECTIONS", onOff(r.connections)),
      ],
    ],
    [
      "own.files",
      [
        s(
          "chat",
          "own.keep",
          "NAWAH_KEEP_MESSAGES_DAYS",
          r.keepMessagesDays === null ? t("own.forever") : t("own.days", { count: r.keepMessagesDays }),
        ),
        s("file", "own.maxFile", "NAWAH_MAX_FILE_MB", t("own.mb", { n: formatNumber(r.maxFileMb) })),
        ...(push === null ? [] : [s("bell", "set.push", "VAPID_PUBLIC_KEY", onOff(push))]),
      ],
    ],
    [
      "own.look",
      [
        s("edit", "own.name", "NAWAH_SERVER_NAME", name ?? t("own.unset")),
        s("image", "own.logo", "NAWAH_LOGO_URL", t(r.logoUrl ? "own.isSet" : "own.unset")),
        s("palette", "own.accent", "NAWAH_ACCENT", r.accent ?? t("own.unset")),
        s("globe", "own.language", "NAWAH_LANGUAGE", t(`own.language.${r.language}`)),
        s("server", "own.mode", "NAWAH_MODE", onOff(r.mode === "workspace")),
      ],
    ],
  ]
  return list
}

export const ServerSettingsPage = () => {
  const { store } = useSessionState()
  const push = usePush()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Setting | null>(null)
  return (
    <Page title={t("set.ownerTitle")}>
      <RowGroup>
        <Row icon="ban" label={t("words.title")} sub={t("words.sub")} href={settingsHref("server-words")} />
      </RowGroup>
      <Lead>{t("own.lead")}</Lead>
      {settingsOf(store.server, push === "none" ? false : typeof push === "string" ? null : true).map(
        ([title, list]) => (
          <Section key={title} title={t(title)}>
            <RowGroup>
              {list.map((s) => (
                <Row
                  key={s.env}
                  icon={s.icon}
                  label={t(s.label)}
                  value={s.now}
                  onClick={() => {
                    setPicked(s)
                    setOpen(true)
                  }}
                />
              ))}
            </RowGroup>
          </Section>
        ),
      )}
      {picked ? (
        <Sheet
          open={open}
          onCancel={() => setOpen(false)}
          label={t(picked.label)}
          title={t(picked.label)}
          className="md:max-w-110"
          foot={
            <Button
              variant="main"
              wide
              onClick={() =>
                void One.Clipboard.setString(picked.env).then((ok) => toast(t(ok ? "common.copied" : "copyFailed")))
              }
            >
              {t("own.copyName")}
            </Button>
          }
        >
          <div className="px-2 pb-2">
            <Lead className="px-2">
              {t("rules.now")}: <b className="text-ink">{picked.now}</b>
            </Lead>
            <Steps
              steps={[
                <>
                  {t("own.step1")}
                  <code dir="ltr" className="mt-1 block w-fit rounded-tight bg-field px-2 py-1 font-mono text-meta">
                    {picked.env}
                  </code>
                </>,
                t("own.step2"),
              ]}
            />
          </div>
        </Sheet>
      ) : null}
    </Page>
  )
}
