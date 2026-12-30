// Settings › Privacy and safety › Privacy › Bots and AI companies: what I allowed, by Bot and by Group, each with a switch to take it back.
import { companyWords, setConsent, withConsents } from "@nawah/client"
import type { Consent } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Empty, Row, RowGroup, Section } from "../../ui/index.ts"
import { useLoad } from "../settings/load.ts"
import { Lead, Page, useOffline } from "../settings/pieces.tsx"
import { useSaves } from "../settings/save.ts"

const load = (session: Session) =>
  session.call("consents.list", {}).then((all) => session.update((s) => withConsents(s, all)))

const keyOf = ({ target, company }: Consent) =>
  `${target._tag === "bot" ? target.botId : target.groupId} ${company.key}`

export const ConsentPage = () => {
  const session = useSession()
  const { store } = useSessionState()
  const offline = useOffline()
  const { state, retry } = useLoad("consents", load)
  const { save, row } = useSaves()
  const all = store.consents ?? []
  const part = (tag: Consent["target"]["_tag"], title: string) => {
    // By name, so a switch doesn't move its row.
    const list = all
      .filter((c) => c.target._tag === tag)
      .sort((a, b) => a.name.localeCompare(b.name) || a.company.key.localeCompare(b.company.key))
    return list.length === 0 ? null : (
      <Section title={title}>
        <RowGroup>
          {list.map((c) => (
            <Row
              key={keyOf(c)}
              icon={tag === "bot" ? "bot" : "users"}
              label={<bdi>{c.name}</bdi>}
              sub={`${t("consent.to", { company: companyWords(c.company, c.ownerName) })}${c.allowed ? "" : ` · ${t("consent.off")}`}`}
              on={c.allowed}
              disabled={offline}
              onToggle={(on) =>
                void save(keyOf(c), () =>
                  session
                    .run((call) => setConsent(call, { target: c.target, companies: [c.company.key] }, on))
                    .then(session.update),
                )
              }
              {...row(keyOf(c))}
            />
          ))}
        </RowGroup>
      </Section>
    )
  }
  return (
    <Page title={t("consent.settings")} state={state} onRetry={retry}>
      <Lead>{t("consent.settingsLead")}</Lead>
      {all.length === 0 ? (
        <Empty icon="bot" title={t("consent.settingsNone")} text={t("consent.settingsNoneText")} />
      ) : (
        <>
          {part("bot", t("consent.bots"))}
          {part("group", t("consent.inGroups"))}
          <p className="m-0 px-3 text-meta text-muted">{t("consent.sent")}</p>
        </>
      )}
    </Page>
  )
}
