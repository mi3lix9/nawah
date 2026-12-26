// Connecting a computer: a one-time command to run there, until it is used or expires. My Bots and computers and New Bot
// both show it.
import { timeLabel } from "@nawah/client"
import type { ConnectorLink } from "@nawah/contracts"
import { One } from "one"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, useToast } from "../../ui/index.ts"
import { loadMePage } from "./data.ts"

/** How often a shown command looks for the computer it connects. */
const LOOK = 4000

export const useConnectLink = () => {
  const session = useSession()
  const connectors = useSessionState().store.connectors
  const [link, setLink] = useState<ConnectorLink | null>(null)
  const [expired, setExpired] = useState(false)
  const [known, setKnown] = useState<ReadonlyArray<string>>([])
  useEffect(() => {
    if (!link || expired) return
    const end = setTimeout(() => setExpired(true), Math.max(0, link.expiresAt - Date.now()))
    const tick = setInterval(() => void loadMePage(session).catch(() => {}), LOOK)
    return () => {
      clearTimeout(end)
      clearInterval(tick)
    }
  }, [session, link, expired])
  // The command was used: the new computer is in the list, so the command can go.
  useEffect(() => {
    if (link && connectors.some((c) => !known.includes(c.id))) setLink(null)
  }, [link, connectors, known])
  /** Rejects when the server doesn't give one. */
  const ask = () =>
    session.call("connectors.createLink", {}).then((l) => {
      setKnown(connectors.map((c) => c.id))
      setExpired(false)
      setLink(l)
    })
  return { link, expired, ask, create: () => ask().catch(() => {}), drop: () => setLink(null) }
}

/** The command in full, on as many lines as it needs, and a button that copies it. */
const Command = ({ command }: { command: string }) => {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 3000)
    return () => clearTimeout(id)
  }, [copied])
  return (
    <div className="flex flex-col items-start gap-2 rounded-control bg-field p-3">
      <code
        aria-label={t("me.connectorCommand")}
        dir="ltr"
        className="w-full text-start font-mono text-meta leading-normal break-all text-ink"
      >
        {command}
      </code>
      <Button
        onClick={() =>
          void One.Clipboard.setString(command).then((ok) => {
            setCopied(ok)
            toast(t(ok ? "common.copied" : "copyFailed"))
          })
        }
      >
        <Icon name={copied ? "check" : "copy"} size={18} />
        {t(copied ? "common.copied" : "me.copy")}
      </Button>
    </div>
  )
}

/** The command until it expires; then a way to get a new one. */
export const LinkBox = ({
  link,
  expired,
  lead,
  onNew,
}: {
  link: ConnectorLink
  expired: boolean
  lead: string
  onNew: () => void
}) =>
  expired ? (
    <div className="flex flex-wrap items-center gap-3">
      <p role="status" className="m-0 text-sub text-ink-2">
        {t("me.expired")}
      </p>
      <Button onClick={onNew}>{t("me.newCommand")}</Button>
    </div>
  ) : (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-sub wrap-anywhere text-ink-2">
        {`${lead ? `${lead} ` : ""}${t("codeWorksOnce", { time: timeLabel(link.expiresAt) })}`}
      </p>
      <Command command={link.command} />
    </div>
  )
