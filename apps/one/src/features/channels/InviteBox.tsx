// A link to send: the code a phone's camera opens, the link itself, Copy and Share.
import { t } from "../../i18n.ts"
import { Button, Icon, Skeleton, useToast } from "../../ui/index.ts"
import { appOrigin } from "../group/origin"
import { QrCode } from "../group/QrCode.tsx"
import { canShare, shareLink } from "../group/share"
import { copyText } from "./data.ts"

/** `path`: null while it is made. */
export const InviteBox = ({ path }: { path: string | null }) => {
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
