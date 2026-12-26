// Phones only (useAuth().pickable): which server this one talks to. An address is checked (GET /api/info) before it is
// used; an invite link brings its server and its invite.
import { type Invite, inviteOf, invitePath, probeServer } from "@nawah/client"
import { Cause, Effect, Exit, Option } from "effect"
import { useState } from "react"
import { replace } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { demoAllowed } from "../../session/backend.ts"
import { useAuth } from "../../session/provider.tsx"
import { demo, hostOf, type Server } from "../../session/server.ts"
import { Button, Field, Icon, ownErrors, Sheet } from "../../ui/index.ts"
import { TextButton } from "./StartPage.tsx"

export const serverLabel = (s: Server | null) =>
  s === null ? t("server.none") : s.kind === "demo" ? t("server.demo") : (s.name ?? hostOf(s.url))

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

/** What was typed: a server, and the invite when it was one's link. */
export const readServer = (typed: string): { readonly address: string; readonly invite: Invite | null } => {
  const text = typed.trim()
  const invite = inviteOf(text)
  // A bare code names no server, so it is read as an address.
  return invite?.origin ? { address: invite.origin, invite } : { address: text, invite: null }
}

export const ServerSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const auth = useAuth()
  const current = auth.server
  const [typed, setTyped] = useState(current?.kind === "real" ? hostOf(current.url) : "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const title = t(current ? "server.change" : "server.choose")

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
    void Effect.runPromiseExit(probeServer(address)).then((exit) => {
      if (Exit.isSuccess(exit)) return use({ kind: "real", url: exit.value.url, name: exit.value.info.name }, invite)
      setBusy(false)
      setError(probeError(exit.cause, address))
    })
  }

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
