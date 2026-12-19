// Blocked people (web BlockedPage): Block someone, then everyone I blocked with Unblock (asked first).
import { shownName } from "@nawah/client"
import { router } from "expo-router"
import { Fragment, useEffect } from "react"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { askUnblock } from "../../features/privacy/ask.ts"
import { loadBlockedList } from "../../features/privacy/actions.ts"
import { Empty, PersonRow, SmallButton } from "../../features/privacy/ui.tsx"
import { Divider, Group, Page, Row } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"

export default function BlockedPage() {
  const session = useSession()
  const { store } = useSessionState()
  useEffect(() => void loadBlockedList(session).catch(() => {}), [session])
  return (
    <Page>
      <Group note={t("blocked.hint")}>
        <Row
          icon="ban"
          danger
          label={t("blocked.add")}
          onPress={() => router.push({ pathname: "/pick-people", params: { target: "block" } })}
        />
        <Divider />
        {store.blocked.length === 0 ? (
          <Empty title={t("blocked.none")} />
        ) : (
          store.blocked.map((p, i) => (
            <Fragment key={p.person.id}>
              {i > 0 ? <Divider /> : null}
              <PersonRow
                p={p}
                sub={`@${p.person.handle}`}
                trailing={
                  <SmallButton
                    label={t("blocked.unblock")}
                    a11y={`${t("blocked.unblock")} ${shownName(p.person)}`}
                    onPress={() => askUnblock(session, p.person.id, shownName(p.person))}
                  />
                }
              />
            </Fragment>
          ))
        )}
      </Group>
    </Page>
  )
}
