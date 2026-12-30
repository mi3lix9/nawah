// "Connect a computer", for someone who has never opened a terminal: where to go, what to open, what to paste, and what
// to do when it says something else. The computer shows up by itself.
import { timeLabel } from "@nawah/client"
import { CONNECTOR_ON_NPM, runsFromNpm } from "@nawah/contracts"
import { One } from "one"
import { type ReactNode, type Ref, useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { haptic } from "../../motion/index.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Segmented, Skeleton, useToast } from "../../ui/index.ts"
import { codeBox } from "../bot/turn/Code.tsx"
import { Live } from "../bot/turn/Turn.tsx"
import { List, More, Note, Page, PageHead, rowClass, Words } from "../bot/settings/parts.tsx"
import { useConnectLink } from "../settings/connect.tsx"

type Os = "mac" | "win" | "lin"
const PASTE: Record<Os, string> = { mac: "⌘ V", win: "Ctrl V", lin: "Ctrl Shift V" }

const Step = ({ n, title, hint, children }: { n: number; title: string; hint?: string; children?: ReactNode }) => (
  <li className="flex gap-3">
    <span
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-pill bg-accent-soft text-sub font-bold text-accent-text"
    >
      {n}
    </span>
    <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
      <div>
        <h4 className="m-0 text-name font-semibold">{title}</h4>
        {hint ? <p className="m-0 text-meta text-muted">{hint}</p> : null}
      </div>
      {children}
    </div>
  </li>
)

export const ConnectPage = ({ done, titleRef }: { done: () => void; titleRef: Ref<HTMLHeadingElement> }) => {
  const { link, expired, create } = useConnectLink()
  const { store } = useSessionState()
  const toast = useToast()
  const [os, setOs] = useState<Os>("mac")
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  /** The computers there were when this opened: another one is the one that just connected. */
  const [known] = useState(() => new Set(store.connectors.map((c) => c.id as string)))
  const added = store.connectors.find((c) => !known.has(c.id))
  /** What to have first, and what can go wrong, follow the server's own command: it may be older or newer than this app. */
  const npm = link ? runsFromNpm(link.command) : CONNECTOR_ON_NPM
  const make = () => {
    setFailed(false)
    setCopied(false)
    void create().then(() => setFailed(true))
  }
  useEffect(make, [])
  useEffect(() => {
    if (added) haptic("success")
  }, [added !== undefined])
  if (added)
    return (
      <Page
        footer={
          <Button variant="main" className="min-w-45" onClick={done}>
            {t("connect.goOn")}
          </Button>
        }
      >
        <div role="status" className="m-auto flex max-w-90 flex-col items-center gap-2 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-pill bg-ok text-on-color">
            <Icon name="check" size={32} />
          </span>
          <h3 ref={titleRef} tabIndex={-1} className="m-0 mt-2 text-title font-bold outline-none">
            {t("connect.done", { computer: `\u2068${added.name}\u2069` })}
          </h3>
          <p className="m-0 text-sub text-muted">{t("connect.doneSub")}</p>
        </div>
      </Page>
    )
  const copy = (command: string) =>
    void One.Clipboard.setString(command).then((ok) => {
      setCopied(ok !== false)
      toast(t(ok === false ? "copyFailed" : "connect.copied"))
    })
  return (
    <Page
      footer={
        <Button wide onClick={done}>
          {t("connect.later")}
        </Button>
      }
    >
      <PageHead titleRef={titleRef} title={t("connect.title")} lead={t("connect.lead")} />
      <ol className="m-0 flex list-none flex-col gap-5 p-0">
        <Step n={1} title={t("connect.go")} hint={t("connect.goHint")} />
        <Step n={2} title={t("connect.t3")} hint={t("connect.t3Hint")}>
          <More title={t("connect.setup")}>
            <ol className="m-0 flex list-decimal flex-col gap-1 rounded-control bg-surface-2 py-3 ps-8 pe-4 text-sub">
              <li>{t("connect.setup1")}</li>
              <li>{t(npm ? "connect.setupNode" : "connect.setup2")}</li>
              {npm ? null : <li>{t("connect.setup3")}</li>}
            </ol>
          </More>
        </Step>
        <Step n={3} title={t("connect.terminal")} hint={t("connect.terminalHint")}>
          <Segmented
            label={t("connect.os")}
            value={os}
            options={[
              { value: "mac", label: "Mac" },
              { value: "win", label: "Windows" },
              { value: "lin", label: "Linux" },
            ]}
            onPick={setOs}
          />
          <p className="m-0 text-sub">{t(`connect.open.${os}`)}</p>
        </Step>
        <Step n={4} title={t("connect.paste")}>
          {link && !expired ? (
            <>
              <code
                dir="ltr"
                aria-label={t("me.connectorCommand")}
                className={`${codeBox} block text-left! font-mono text-meta select-text wrap-anywhere`}
              >
                {link.command}
              </code>
              <Button variant="main" wide onClick={() => copy(link.command)}>
                <Icon name={copied ? "check" : "copy"} size={20} />
                {t(copied ? "common.copied" : "me.copy")}
              </Button>
              <p className="m-0 text-meta text-muted">
                {t("connect.toPaste")} <bdi dir="ltr">{PASTE[os]}</bdi>.{" "}
                {t("connect.once", { time: timeLabel(link.expiresAt) })}
              </p>
            </>
          ) : expired || failed ? (
            <div role="alert">
              <Note
                action={
                  <Button variant="main" onClick={make}>
                    {t(expired ? "connect.new" : "bs.retry")}
                  </Button>
                }
              >
                <b className="block font-semibold">{t(expired ? "connect.ranOut" : "connect.noCommand")}</b>
                {t(expired ? "connect.ranOutSub" : "connect.noCommandSub")}
              </Note>
            </div>
          ) : (
            <div role="status" aria-label={t("common.loading")}>
              <Skeleton className="h-20 rounded-control" />
            </div>
          )}
        </Step>
      </ol>
      {link && !expired ? (
        <p
          role="status"
          className="m-0 mt-5 flex items-center gap-3 rounded-control border border-rule px-4 py-3 text-sub"
        >
          <Live />
          {t("connect.waiting")}
        </p>
      ) : null}
      <More title={t("connect.help")}>
        <List label={t("connect.help")}>
          {(npm ? (["npx", "t3"] as const) : (["bun", "file", "t3"] as const)).map((key) => (
            <li key={key} className={rowClass}>
              <Words title={t(`connect.help.${key}`)} sub={t(`connect.help.${key}Do`)} />
            </li>
          ))}
        </List>
      </More>
    </Page>
  )
}
