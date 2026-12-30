// Settings › Privacy: questions with the answer beside them, each question's own page, and Blocked people.
import {
  exceptionLists,
  personById,
  PRIVACY_BASE_ORDER,
  PRIVACY_ORDER,
  privacyRule,
  privacySummary,
  shownName,
  withoutException,
} from "@nawah/client"
import type { PersonWithStatus, PrivacyKey, PrivacyRule } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { type ReactNode, useMemo } from "react"
import { settingsHref } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Choice, Empty, IconButton, type IconName, Row, RowGroup, Section } from "../../ui/index.ts"
import { useLoad } from "../settings/load.ts"
import { Lead, NotSaved, Page, useOffline } from "../settings/pieces.tsx"
import { useSaves } from "../settings/save.ts"
import { PersonAvatar } from "../shell/avatars.tsx"
import { loadBlockedList, loadContactsList, loadPrivacy, setReadReceipts, updateRule } from "./actions.ts"

const ICONS: Record<PrivacyKey, IconName> = {
  messages: "chat",
  lastSeen: "clock",
  photo: "image",
  groupAdds: "users",
  search: "search",
  forwards: "forward",
}

/** Who may write to me comes first: it is asked for most. */
const ORDER: ReadonlyArray<PrivacyKey> = ["messages", ...PRIVACY_ORDER.filter((k) => k !== "messages")]

export const PrivacyPage = () => {
  const session = useSession()
  const { store } = useSessionState()
  const offline = useOffline()
  const { state, retry } = useLoad("privacy", loadPrivacy)
  const { save, row } = useSaves()
  const { privacy } = store
  return (
    <Page title={t("set.privacy")} root state={state} onRetry={retry}>
      <RowGroup>
        {ORDER.map((key) => (
          <Row
            key={key}
            icon={ICONS[key]}
            label={t(`privacy.ask.${key}`)}
            value={privacySummary(privacy[key])}
            href={settingsHref(`privacy-${key}`)}
          />
        ))}
      </RowGroup>
      <RowGroup>
        <Row
          icon="checkCheck"
          label={t("privacy.readReceipts")}
          sub={t("privacy.receiptsSub")}
          on={privacy.readReceipts}
          disabled={offline}
          onToggle={(on) => void save("receipts", () => setReadReceipts(session, on))}
          {...row("receipts")}
        />
      </RowGroup>
      {store.consents === null ? null : (
        <RowGroup>
          <Row
            icon="bot"
            label={t("consent.settings")}
            value={
              store.consents.some((c) => c.allowed) ? formatNumber(store.consents.filter((c) => c.allowed).length) : ""
            }
            href={settingsHref("ai")}
          />
        </RowGroup>
      )}
      <RowGroup>
        <Row
          icon="ban"
          label={t("blocked.title")}
          value={store.blocked.length ? formatNumber(store.blocked.length) : t("privacy.base.nobody")}
          href={settingsHref("blocked")}
        />
      </RowGroup>
    </Page>
  )
}

/** A person whose name opens their profile; `end` is a control of its own beside it. */
const PersonRow = ({ p, end }: { p: PersonWithStatus; end: ReactNode }) => (
  <Row
    lead={<PersonAvatar person={p.person} size={36} />}
    label={<bdi>{shownName(p.person)}</bdi>}
    sub={iso(`@${p.person.handle}`)}
    flat
    onClick={() => openSheet({ _tag: "Profile", id: p.person.id })}
    end={end}
  />
)

/** What the answer means for the others, and for me. */
const noteOf = (k: PrivacyKey, { base, allow }: PrivacyRule) => {
  switch (k) {
    case "messages":
      return t(`privacy.note.messages.${base}`)
    case "lastSeen":
      // It works both ways only for someone who hides from everybody.
      return base !== "nobody"
        ? `${t("privacy.note.lastSeen")} ${t("privacy.note.lastSeenIf")}`
        : allow.length
          ? t("privacy.note.lastSeen")
          : `${t("privacy.note.lastSeen")} ${t("privacy.note.lastSeenNow")}`
    case "photo":
      return t(base === "nobody" ? "privacy.note.photoNobody" : "privacy.note.photo")
    default:
      return t(`privacy.note.${k}`)
  }
}

/** The rules, and the people their lists name. */
const loadWho = (session: Session) => Promise.all([loadPrivacy(session), loadContactsList(session)])

/** One question: Everyone, My contacts or No one, then the people it never or always applies to. */
export const WhoPage = ({ k }: { k: PrivacyKey }) => {
  const session = useSession()
  const { store } = useSessionState()
  const offline = useOffline()
  const { state, retry } = useLoad("privacy", loadWho)
  const { save, row } = useSaves()
  const rule = privacyRule(store, k)
  const shows = exceptionLists(rule.base)
  const people = (which: "allow" | "deny") => (
    <Section title={t(which === "allow" ? "privacy.always" : "privacy.never")}>
      <RowGroup>
        {rule[which].map((id) => {
          const p = personById(store, id)
          const name = p ? shownName(p.person) : t("privacy.someone")
          const end = (
            <IconButton
              label={t("privacy.removeName", { name })}
              icon="close"
              disabled={offline}
              onClick={() => void save("rule", () => updateRule(session, k, (r) => withoutException(r, which, id)))}
            />
          )
          return p ? <PersonRow key={id} p={p} end={end} /> : <Row key={id} icon="user" label={name} end={end} />
        })}
        <Row
          icon="plus"
          tone="accent"
          label={t("privacy.addPeople")}
          disabled={offline}
          onClick={() => openSheet({ _tag: "PickPeople", target: which, key: k })}
        />
      </RowGroup>
    </Section>
  )
  const question = t(`privacy.ask.${k}`)
  return (
    <Page title={question} state={state} onRetry={retry}>
      <Section hint={noteOf(k, rule)}>
        <Choice
          label={question}
          value={rule.base}
          options={PRIVACY_BASE_ORDER.map((base) => ({ value: base, label: t(`privacy.base.${base}`) }))}
          disabled={offline}
          onPick={(base) =>
            base !== rule.base && void save("rule", () => updateRule(session, k, (r) => ({ ...r, base })))
          }
        />
        <NotSaved {...row("rule")} />
      </Section>
      {shows.deny ? people("deny") : null}
      {shows.allow ? people("allow") : null}
    </Page>
  )
}

export const BlockedPage = () => {
  const { store } = useSessionState()
  const offline = useOffline()
  const { state, retry } = useLoad("blocked", loadBlockedList)
  const people = store.blocked
  const rows = useMemo(
    () =>
      people.map((p) => {
        const name = shownName(p.person)
        return {
          key: p.person.id as string,
          node: (
            <PersonRow
              p={p}
              end={
                <Button
                  aria-label={`${t("blocked.unblock")} ${name}`}
                  disabled={offline}
                  onClick={() => openSheet({ _tag: "ConfirmBlock", personId: p.person.id, name, block: false })}
                >
                  {t("blocked.unblock")}
                </Button>
              }
            />
          ),
        }
      }),
    [people, offline],
  )
  return (
    <Page
      title={t("blocked.title")}
      state={state}
      onRetry={retry}
      // Also when it is empty: with the first person blocked the page stays the same one, and so does the focus.
      list={rows}
    >
      <Lead>{t("blocked.about")}</Lead>
      {rows.length ? null : <Empty icon="ban" title={t("blocked.none")} />}
      <RowGroup>
        <Row
          icon="ban"
          label={t("blocked.add")}
          disabled={offline}
          onClick={() => openSheet({ _tag: "PickPeople", target: "block", key: null })}
        />
      </RowGroup>
    </Page>
  )
}
