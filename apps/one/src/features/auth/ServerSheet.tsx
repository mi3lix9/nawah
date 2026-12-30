// Phones only (useAuth().pickable): which server this one talks to. An address is checked (GET /api/info) before it is
// used; an invite link brings its server and its invite.
import { type Invite, invitePath, isBlocked, probeServer, serverRefusal } from "@nawah/client"
import type { ServerInfo } from "@nawah/contracts"
import { Cause, Effect, Exit, Option } from "effect"
import { useState } from "react"
import { replace } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { refreshBlocked } from "../../session/blockedServers.ts"
import { demoAllowed } from "../../session/backend.ts"
import { useAuth } from "../../session/provider.tsx"
import { demo, hostOf, type Server } from "../../session/server.ts"
import { Button, Field, Icon, ownErrors, Sheet } from "../../ui/index.ts"
import { readServer } from "../join/links.ts"
import { ServerCheck } from "./ServerCheck.tsx"
import { TextButton } from "./StartPage.tsx"

export const serverLabel = (s: Server | null) =>
  s === null ? t("server.none") : s.kind === "demo" ? t("server.demo") : (s.name ?? hostOf(s.url))

/** Refuses servers without what the stores ask of one. Off until reports and account deletion are merged. */
const requireSafety = process.env.ONE_PUBLIC_NAWAH_REQUIRE_SAFETY === "1"

interface Found {
  readonly url: string
  readonly info: ServerInfo
  readonly invite: Invite | null
}

/** The probe's failure in the app's words. */
const probeError = (cause: Cause.Cause<{ readonly _tag: string; readonly message: string }>, typed: string) => {
  const e = Cause.findErrorOption(cause)
  if (Option.isNone(e)) return t("common.error")
  const url = `\u2066${typed}\u2069`
  return e.value._tag === "ServerUnreachable"
    ? t("server.unreachable", { url })
    : e.value._tag === "NotANawahServer"
      ? t("server.notNawah", { url })
      : e.value.message
}

export const ServerSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const auth = useAuth()
  const current = auth.server
  const [typed, setTyped] = useState(current?.kind === "real" ? hostOf(current.url) : "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** The address answered: what it says of itself is shown before it is used. */
  const [found, setFound] = useState<Found | null>(null)
  const title = found ? t("server.checkTitle") : t(current ? "server.change" : "server.choose")

  const use = (s: Server, invite: Invite | null = null) => {
    setBusy(true)
    return auth.changeServer(s).then(() => {
      setBusy(false)
      onClose()
      if (invite) void replace(invitePath(invite))
    })
  }
  const connect = () => {
    if (busy) return
    const { address, invite } = readServer(typed)
    if (address === "") return setError(t("server.empty"))
    setBusy(true)
    setError(null)
    void refreshBlocked().then(async (blocked) => {
      const refuse = (why: "blocked" | "unsafe") => setError(t(`server.${why}`))
      // A blocked server isn't even asked.
      if (isBlocked(address, blocked)) {
        setBusy(false)
        return refuse("blocked")
      }
      const exit = await Effect.runPromiseExit(probeServer(address))
      setBusy(false)
      if (Exit.isFailure(exit)) return setError(probeError(exit.cause, address))
      const why = serverRefusal(exit.value, { blocked, requireSafety })
      if (why) return refuse(why)
      setFound({ ...exit.value, invite })
    })
  }

  if (found)
    return (
      <Sheet label={title} title={title} open={open} onCancel={onClose} onBack={() => setFound(null)}>
        <ServerCheck
          url={found.url}
          info={found.info}
          busy={busy}
          onUse={() => void use({ kind: "real", url: found.url, name: found.info.name }, found.invite)}
        />
      </Sheet>
    )
  return (
    <Sheet label={title} title={title} open={open} onCancel={onClose}>
      <form
        {...ownErrors}
        aria-label={title}
        className="flex flex-col gap-4 px-4 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          connect()
        }}
      >
        <p className="m-0 text-body text-ink-2">{t("server.about")}</p>
        <Field
          label={t("server.link")}
          inputMode="url"
          enterKeyHint="go"
          autoComplete="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="chat.example"
          value={typed}
          onChange={(v) => {
            setTyped(v)
            setError(null)
          }}
          error={error}
          {...(auth.boot === "signed-in" ? { hint: t("server.signsOut") } : {})}
        />
        <Button variant="main" wide type="submit" busy={busy}>
          {busy ? t("server.checking") : t("server.connect")}
        </Button>
        {demoAllowed && current?.kind !== "demo" ? (
          <div className="flex flex-col gap-2">
            <Button wide disabled={busy} onClick={() => void use(demo)}>
              {t("server.trySample")}
            </Button>
            <p className="m-0 text-center text-meta text-muted">{t("server.sampleAbout")}</p>
          </div>
        ) : null}
      </form>
    </Sheet>
  )
}

/** The signed-out pages' line: the server in use, and a button that opens the sheet. */
export const ServerLine = ({ onChange }: { onChange: () => void }) => {
  const { server } = useAuth()
  return (
    <div className="flex items-center justify-center gap-1.5 text-sub text-ink-2">
      <Icon name="globe" size={18} />
      <span dir="auto" className="min-w-0 truncate">
        {serverLabel(server)}
      </span>
      <TextButton label={t(server ? "server.change" : "server.choose")} onClick={onChange} />
    </div>
  )
}
