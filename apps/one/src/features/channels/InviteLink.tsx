// A link to send: the code a phone's camera opens, the link itself, Copy and Share, and another link in its place.
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { Button, Confirm, Failed, Icon, Row, RowGroup, Skeleton, useToast } from "../../ui/index.ts"
import { appOrigin } from "../group/origin"
import { QrCode } from "../group/QrCode.tsx"
import { canShare, shareLink } from "../group/share"
import { copyText } from "./data.ts"

/** `path`: null while it is made. */
const InviteBox = ({ path }: { path: string | null }) => {
  const toast = useToast()
  const url = path === null ? null : `${appOrigin()}${path}`
  return (
    <div className="flex flex-col items-center gap-3 rounded-card bg-bubble p-4">
      {url ? <QrCode text={url} label={t("ch.qr")} /> : <Skeleton className="h-44 w-44" />}
      <p
        dir="ltr"
        data-invite=""
        className="m-0 min-h-6 max-w-full text-center text-sub font-semibold wrap-anywhere text-ink select-text"
      >
        {url ?? <span role="status">{t("common.loading")}</span>}
      </p>
      <div className="flex w-full gap-2">
        <Button
          variant="main"
          className="flex-1"
          disabled={!url}
          onClick={() => url && copyText(url, () => toast(t("post.linkCopied")))}
        >
          <Icon name="copy" size={20} />
          {t("post.copy")}
        </Button>
        {canShare() ? (
          <Button className="flex-1" disabled={!url} onClick={() => url && void shareLink(url).catch(() => {})}>
            <Icon name="share" size={20} />
            {t("story.share")}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/** `load` asks for its code, `reset` makes another, `id` says whose link it is. */
export const InviteLink = ({
  id,
  load,
  reset,
  pathOf,
  resetLabel,
  resetText,
}: {
  id: string
  load: () => Promise<string>
  reset: () => Promise<string>
  pathOf: (code: string) => string
  resetLabel: string
  resetText: string
}) => {
  const toast = useToast()
  const [code, setCode] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    let live = true
    setCode(null)
    setFailed(false)
    load().then(
      (c) => live && setCode(c),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` belongs to `id`
  }, [id, tries])
  if (failed) return <Failed title={t("ch.noLink")} onRetry={() => setTries((n) => n + 1)} />
  return (
    <>
      <InviteBox path={code === null ? null : pathOf(code)} />
      <RowGroup>
        <Row
          icon="ban"
          label={resetLabel}
          sub={t("ch.newLinkSub")}
          disabled={code === null}
          onClick={() => setAsking(true)}
        />
      </RowGroup>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("ch.newLinkTitle")}
        text={resetText}
        action={t("ch.newLinkDo")}
        onConfirm={() =>
          void reset().then(
            (c) => {
              setCode(c)
              toast(t("ch.newLinkDone"))
            },
            (e: Error) => toast(e.message),
          )
        }
      />
    </>
  )
}
