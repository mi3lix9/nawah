// Native only (useAuth().pickable): which server this phone talks to, like apps/mobile's change-server screen.
// The sheet checks an address with the client's probe (GET /api/info) before switching; the demo is one tap.
import { probeServer } from "@nawah/client"
import { Cause, Effect, Exit, Option } from "effect"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { demoAllowed } from "../../session/backend.ts"
import { useAuth } from "../../session/provider.tsx"
import { demo, hostOf, type Server } from "../../session/server.ts"
import { Button, cn, Icon, Input, Sheet } from "../../ui/index.ts"

export const serverLabel = (s: Server | null) =>
  s === null ? t("server.none") : s.kind === "demo" ? t("server.demo") : (s.name ?? hostOf(s.url))

/** The probe's failure in the app's words. */
const probeError = (cause: Cause.Cause<{ readonly _tag: string; readonly message: string }>, typed: string) => {
  const e = Cause.findErrorOption(cause)
  if (Option.isNone(e)) return t("common.error")
  const url = typed.trim()
  return e.value._tag === "ServerUnreachable"
    ? t("server.unreachable", { url })
    : e.value._tag === "NotANawahServer"
      ? t("server.notNawah", { url })
      : e.value.message
}

export const ServerSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const auth = useAuth()
  const current = auth.server
  const [url, setUrl] = useState(current?.kind === "real" ? hostOf(current.url) : "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const signedIn = auth.boot === "signed-in"

  const use = (s: Server) => {
    setBusy(true)
    return auth.changeServer(s).then(() => {
      setBusy(false)
      onClose()
    })
  }
  const connect = () => {
    if (busy || url.trim() === "") return
    setBusy(true)
    setError(null)
    void Effect.runPromiseExit(probeServer(url)).then((exit) => {
      if (Exit.isSuccess(exit)) return use({ kind: "real", url: exit.value.url, name: exit.value.info.name })
      setBusy(false)
      setError(probeError(exit.cause, url))
    })
  }

  return (
    <Sheet label={t("server.title")} open={open} onCancel={onClose}>
      <form
        aria-label={t("server.title")}
        className="flex flex-col gap-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        onSubmit={(e) => {
          e.preventDefault()
          connect()
        }}
      >
        <div>
          <h2 className="text-lg font-semibold">{current ? t("server.change") : t("server.choose")}</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">{demoAllowed ? t("server.sub") : t("server.subReal")}</p>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("server.address")}
          <Input
            aria-label={t("server.address")}
            aria-invalid={error ? "true" : "false"}
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="nawah.example.com"
            className="h-11 text-[15px]"
            value={url}
            onChange={(e) => {
              setUrl(e.currentTarget.value)
              setError(null)
            }}
          />
        </label>
        {error ? (
          <p role="alert" className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
        <Button variant="primary" type="submit" className="h-11" disabled={busy || url.trim() === ""}>
          {busy ? t("server.checking") : t("server.connect")}
        </Button>
        {signedIn ? <p className="-mt-2 text-xs text-[var(--muted)]">{t("server.signsOut")}</p> : null}
        {demoAllowed ? (
          <>
            <div className="flex items-center gap-3 text-xs text-[var(--muted)]" aria-hidden="true">
              <span className="h-px flex-1 bg-[var(--rule)]" />
              {t("server.or")}
              <span className="h-px flex-1 bg-[var(--rule)]" />
            </div>
            <Button
              variant="secondary"
              className="h-11"
              disabled={busy || current?.kind === "demo"}
              onClick={() => void use(demo)}
            >
              {current?.kind === "demo" ? <Icon name="check" size={16} /> : null}
              {t("server.useDemo")}
            </Button>
            <p className="-mt-2 text-center text-xs text-[var(--muted)]">{t("server.demoAbout")}</p>
          </>
        ) : null}
      </form>
    </Sheet>
  )
}

/** The signed-out screens' line: the server in use and a Change button that opens the sheet. */
export const ServerLine = ({ onChange, className }: { onChange: () => void; className?: string }) => {
  const { server } = useAuth()
  return (
    <div className={cn("flex items-center justify-center gap-2 text-sm text-[var(--muted)]", className)}>
      <Icon name="globe" size={15} />
      <span dir="auto" className="min-w-0 truncate">
        {serverLabel(server)}
      </span>
      <button type="button" className="shrink-0 font-semibold text-[var(--accent)]" onClick={onChange}>
        {server ? t("server.change") : t("server.choose")}
      </button>
    </div>
  )
}
