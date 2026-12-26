// My own invite link: whoever opens it lands in a Chat with me.
import { personInvitePath } from "@nawah/contracts"
import { One } from "one"
import { useCallback, useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useAuth, useSession } from "../../session/provider.tsx"
import { Button, Failed, Icon, Sheet, Skeleton, useToast } from "../../ui/index.ts"
import { absoluteHref } from "../shell/platform.ts"

/** Where the browser can hand a link to other apps; phones always can. */
const canShare = process.env.ONE_PLATFORM !== "web" || "share" in (globalThis.navigator ?? {})

export const InviteSomeone = ({ onClose }: { onClose: () => void }) => {
  const session = useSession()
  const { server } = useAuth()
  const toast = useToast()
  const [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    setError(null)
    session.call("people.inviteCode", {}).then(setCode, (e: Error) => setError(e.message))
  }, [session])
  useEffect(load, [load])
  // A phone has no address of its own: its server's is the app's in the browser.
  const path = code === null ? null : personInvitePath(code)
  const link =
    path === null
      ? null
      : process.env.ONE_PLATFORM !== "web" && server?.kind === "real"
        ? new URL(path, server.url).href
        : absoluteHref(path)
  const copy = () =>
    void One.Clipboard.setString(link!).then((ok) => toast(ok ? t("common.copied") : t("copyFailed")))
  return (
    <Sheet
      label={t("first.someone")}
      title={t("first.someone")}
      open
      onCancel={onClose}
      foot={
        link === null ? null : (
          <div className="flex gap-2">
            <Button variant="main" className="flex-1" onClick={copy}>
              <Icon name="copy" size={20} />
              {t("first.copy")}
            </Button>
            {canShare ? (
              <Button
                className="flex-1"
                onClick={() => void One.Share.share([{ type: "url", value: link }]).catch(() => {})}
              >
                <Icon name="share" size={20} />
                {t("first.share")}
              </Button>
            ) : null}
          </div>
        )
      }
    >
      <div className="flex flex-col gap-4 px-4 pb-2">
        <p className="m-0 text-body text-ink-2">{t("first.someoneSub")}</p>
        {error ? (
          <Failed text={error} onRetry={load} />
        ) : link === null ? (
          <Skeleton className="h-13 w-full rounded-control" />
        ) : (
          <p
            dir="ltr"
            className="m-0 rounded-control bg-field px-4 py-3 text-center text-sub break-all text-ink select-text"
          >
            {link.replace(/^https?:\/\//, "")}
          </p>
        )}
      </div>
    </Sheet>
  )
}
