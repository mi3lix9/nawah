// Phones only: what a server says of itself, before the person joins it (specs/policies/SPEC.md §5).
import type { ServerInfo } from "@nawah/contracts"
import { iso, t } from "../../i18n.ts"
import { hostOf } from "../../session/server.ts"
import { Button, Icon, Row, RowGroup } from "../../ui/index.ts"
import { openUrl } from "../conversation/message/open.ts"

export const ServerCheck = ({
  url,
  info,
  busy,
  onUse,
}: {
  url: string
  info: ServerInfo
  busy: boolean
  onUse: () => void
}) => {
  const link = (href: string | null) => (href === null ? null : () => void openUrl(href))
  const [privacy, terms] = [link(info.privacyUrl), link(info.termsUrl)]
  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <p className="m-0 text-body text-ink-2">{t("server.checkText")}</p>
      <RowGroup>
        <Row
          icon="server"
          label={<bdi>{info.name ?? hostOf(url)}</bdi>}
          {...(info.name ? { sub: iso(hostOf(url)) } : {})}
        />
        {info.operator ? <Row icon="user" label={<bdi>{info.operator}</bdi>} sub={t("pol.runBy")} /> : null}
        {info.contact ? (
          <Row
            icon="info"
            label={iso(info.contact)}
            sub={t("pol.contact")}
            onClick={() => void openUrl(`mailto:${info.contact}`)}
          />
        ) : null}
        {privacy ? <Row icon="shield" label={t("pol.privacy")} onClick={privacy} /> : null}
        {terms ? <Row icon="file" label={t("pol.terms")} onClick={terms} /> : null}
      </RowGroup>
      {info.operator ? null : (
        <div role="note" className="flex items-start gap-3 rounded-control bg-warn-soft px-4 py-3 text-sub text-ink">
          <Icon name="info" size={20} className="mt-0.5 text-warn" />
          <span className="min-w-0 flex-1 wrap-anywhere">
            <b className="block font-semibold">{t("server.unsaid")}</b>
            {t("server.unsaidText")}
          </span>
        </div>
      )}
      <Button variant="main" wide busy={busy} onClick={onUse}>
        {t("server.use")}
      </Button>
    </div>
  )
}
