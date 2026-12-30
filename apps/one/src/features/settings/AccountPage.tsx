// Settings › Account: how I get in, and the way out for good.
import { settingsHref } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Row, RowGroup } from "../../ui/index.ts"
import { Page, useOffline } from "./pieces.tsx"

export const AccountPage = () => {
  const { store } = useSessionState()
  const offline = useOffline()
  return (
    <Page title={t("set.account")} root>
      <RowGroup>
        <Row
          icon="key"
          label={t("password.change")}
          disabled={offline}
          onClick={() => openSheet({ _tag: "ChangePassword" })}
        />
        <Row icon="laptop" label={t("set.devices")} href={settingsHref("devices")} />
      </RowGroup>
      {store.server.accountDeletion ? (
        <RowGroup className="mt-2">
          <Row
            icon="trash"
            tone="danger"
            label={t("del.title")}
            sub={t("del.rowSub")}
            href={settingsHref("delete-account")}
          />
        </RowGroup>
      ) : null}
    </Page>
  )
}
