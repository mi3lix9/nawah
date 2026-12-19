// Port of apps/web/src/features/privacy/view.ts (pages): Privacy and Security's top half, one rule's page, Blocked
// people and Contacts. One component on every platform; the rows are the settings card's (../settings/parts.tsx).
import {
  exceptionLists,
  personById,
  PRIVACY_BASE_ORDER,
  PRIVACY_ORDER,
  presenceOf,
  privacyRule,
  privacySummary,
  shownName,
  statusWords,
  withoutException,
} from "@nawah/client"
import type { PersonWithStatus, PrivacyKey } from "@nawah/contracts"
import { useEffect, useState, type ReactNode } from "react"
import { settingsHref } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, type IconName, SearchField, Switch, useToast } from "../../ui/index.ts"
import { SettingsGroup, SettingsRow, Tile } from "../settings/parts.tsx"
import { PersonAvatar } from "../shell/avatars.tsx"
import { loadBlockedList, loadContactsList, loadPrivacy, setReadReceipts, updateRule } from "./actions.ts"

/** Each key's tile on Privacy and Security (the web's PRIVACY_TILES). */
const TILES: Record<PrivacyKey, readonly [IconName, string]> = {
  lastSeen: ["clock", "#22c55e"],
  photo: ["image", "#3b82f6"],
  messages: ["chat", "#8b5cf6"],
  groupAdds: ["users", "#f97316"],
  search: ["search", "#14b8a6"],
  forwards: ["forward", "#0ea5e9"],
}

const Muted = ({ children }: { children: ReactNode }) => (
  <span dir="auto" className="max-w-[45%] shrink-0 truncate text-sm text-[var(--muted)]">
    {children}
  </span>
)

/** A person: the avatar and name open their profile; `trailing` sits beside that button, never inside it. */
export const PersonRow = ({ p, sub, trailing }: { p: PersonWithStatus; sub?: string; trailing?: ReactNode }) => {
  const { store } = useSessionState()
  return (
    <li className="flex items-center gap-1 border-b border-[var(--rule)] pe-2 last:border-b-0">
      <button
        type="button"
        aria-label={shownName(p.person)}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 ps-3.5 text-start text-sm transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none"
        onClick={() => openSheet({ _tag: "Profile", id: p.person.id })}
      >
        <PersonAvatar person={p.person} size={36} dot={presenceOf(store, p)} />
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate font-medium">
            {shownName(p.person)}
          </span>
          <span className="block truncate text-xs text-[var(--muted)]">{sub ?? statusWords(store, p, Date.now())}</span>
        </span>
      </button>
      {trailing}
    </li>
  )
}

const IconAction = ({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: IconName
  label: string
  onClick: () => void
  danger?: boolean
}) => (
  <button
    type="button"
    aria-label={label}
    className={cn(
      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)]",
      danger ? "hover:text-[var(--danger)]" : "hover:text-[var(--ink)]",
    )}
    onClick={onClick}
  >
    <Icon name={icon} size={16} />
  </button>
)

/** The top of Privacy and Security: the six rules, Read receipts, Blocked people. Password and sessions follow. */
export const PrivacySections = () => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  useEffect(() => void loadPrivacy(session).catch(() => {}), [session])
  const privacy = store.privacy
  return (
    <>
      <SettingsGroup title={t("privacy.section")}>
        {PRIVACY_ORDER.map((key) => {
          const [icon, color] = TILES[key]
          return (
            <SettingsRow
              key={key}
              lead={<Tile icon={icon} color={color} />}
              label={t(`privacy.key.${key}`)}
              trailing={<Muted>{privacySummary(privacy[key])}</Muted>}
              href={settingsHref(`privacy-${key}`)}
              chevron="always"
            />
          )
        })}
      </SettingsGroup>
      <SettingsGroup hint={t("privacy.readReceiptsHint")}>
        <SettingsRow
          lead={<Tile icon="checkCheck" color="#16a34a" />}
          label={t("privacy.readReceipts")}
          trailing={
            <Switch
              label={t("privacy.readReceipts")}
              checked={privacy.readReceipts}
              onCheckedChange={(on) => void setReadReceipts(session, on).catch((e: Error) => toast(e.message))}
            />
          }
        />
      </SettingsGroup>
      <SettingsGroup>
        <SettingsRow
          lead={<Tile icon="ban" color="#ef4444" />}
          label={t("blocked.title")}
          trailing={store.blocked.length > 0 ? <Muted>{store.blocked.length.toLocaleString()}</Muted> : null}
          href={settingsHref("blocked")}
          chevron="always"
        />
      </SettingsGroup>
    </>
  )
}

/** One rule: Everybody / My contacts / Nobody, then the exception lists that base shows. */
export const PrivacyKeyPage = ({ k }: { k: PrivacyKey }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const rule = privacyRule(store, k)
  const shows = exceptionLists(rule.base)
  const failed = (e: Error) => toast(e.message)
  const list = (which: "allow" | "deny") => (
    <SettingsGroup title={t(which === "allow" ? "privacy.alwaysAllow" : "privacy.neverAllow")}>
      {rule[which].map((id) => {
        const p = personById(store, id)
        const name = p ? shownName(p.person) : id
        const remove = (
          <IconAction
            icon="close"
            danger
            label={t("privacy.removeName", { name })}
            onClick={() => void updateRule(session, k, (r) => withoutException(r, which, id)).catch(failed)}
          />
        )
        return p ? (
          <PersonRow key={id} p={p} sub={`@${p.person.handle}`} trailing={remove} />
        ) : (
          <SettingsRow key={id} icon="user" label={name} trailing={remove} />
        )
      })}
      <SettingsRow
        icon="userPlus"
        tone="accent"
        label={t("privacy.addPeople")}
        onClick={() => openSheet({ _tag: "PickPeople", target: which, key: k })}
      />
    </SettingsGroup>
  )
  return (
    <>
      <SettingsGroup title={t(`privacy.question.${k}`)} hint={t(`privacy.hint.${k}`)}>
        <li role="radiogroup" aria-label={t(`privacy.question.${k}`)} className="divide-y divide-[var(--rule)]">
          {PRIVACY_BASE_ORDER.map((base) => {
            const on = rule.base === base
            return (
              <button
                key={base}
                type="button"
                role="radio"
                aria-checked={on}
                className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm font-medium transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none"
                onClick={() => void updateRule(session, k, (r) => ({ ...r, base })).catch(failed)}
              >
                <span className="min-w-0 flex-1">{t(`privacy.base.${base}`)}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors",
                    on ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--rule-strong)]",
                  )}
                >
                  {on ? <Icon name="check" size={13} /> : null}
                </span>
              </button>
            )
          })}
        </li>
      </SettingsGroup>
      <div key={rule.base} className="flex flex-col gap-6 motion-safe:animate-[fade-in_150ms_ease-out]">
        {shows.deny ? list("deny") : null}
        {shows.allow ? list("allow") : null}
        <p className="-mt-4 px-1 text-xs leading-relaxed text-[var(--muted)]">{t("privacy.exceptionsHint")}</p>
      </div>
    </>
  )
}

export const BlockedPage = () => {
  const session = useSession()
  const { store } = useSessionState()
  useEffect(() => void loadBlockedList(session).catch(() => {}), [session])
  return (
    <SettingsGroup label={t("blocked.title")} hint={t("blocked.hint")}>
      <SettingsRow
        icon="ban"
        tone="danger"
        label={t("blocked.add")}
        onClick={() => openSheet({ _tag: "PickPeople", target: "block", key: null })}
      />
      {store.blocked.length === 0 ? (
        <li role="status" className="px-3.5 py-6 text-center text-sm text-[var(--muted)]">
          {t("blocked.none")}
        </li>
      ) : (
        store.blocked.map((p) => (
          <PersonRow
            key={p.person.id}
            p={p}
            sub={`@${p.person.handle}`}
            trailing={
              <Button
                className="h-8 px-3"
                aria-label={`${t("blocked.unblock")} ${shownName(p.person)}`}
                onClick={() =>
                  openSheet({ _tag: "ConfirmBlock", personId: p.person.id, name: shownName(p.person), block: false })
                }
              >
                {t("blocked.unblock")}
              </Button>
            }
          />
        ))
      )}
    </SettingsGroup>
  )
}

export const ContactsPage = () => {
  const session = useSession()
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  useEffect(() => void loadContactsList(session).catch(() => {}), [session])
  const q = query.trim().toLowerCase().replace(/^@/, "")
  const all = store.contacts
  const shown = all.filter(
    (p) =>
      q === "" ||
      shownName(p.person).toLowerCase().includes(q) ||
      p.person.displayName.toLowerCase().includes(q) ||
      p.person.handle.toLowerCase().includes(q),
  )
  return (
    <>
      <SearchField label={t("contacts.search")} value={query} onChange={setQuery} className="h-10" />
      <SettingsGroup
        label={t("contacts.title")}
        title={all.length > 0 ? t("contacts.count", { count: all.length }) : undefined}
      >
        <SettingsRow
          icon="userPlus"
          tone="accent"
          label={t("contacts.addPerson")}
          onClick={() => openSheet({ _tag: "PickPeople", target: "contact", key: null })}
        />
        {shown.length === 0 ? (
          <li role="status" className="px-3.5 py-8 text-center">
            <p className="text-sm font-medium">{t(all.length === 0 ? "contacts.none" : "contacts.noMatch")}</p>
            {all.length === 0 ? <p className="mt-1 text-xs text-[var(--muted)]">{t("contacts.noneHint")}</p> : null}
          </li>
        ) : (
          shown.map((p) => (
            <PersonRow
              key={p.person.id}
              p={p}
              trailing={
                <span className="flex shrink-0 gap-0.5">
                  <IconAction
                    icon="edit"
                    label={t("contacts.rename", { name: shownName(p.person) })}
                    onClick={() => openSheet({ _tag: "EditContact", personId: p.person.id })}
                  />
                  <IconAction
                    icon="trash"
                    danger
                    label={`${t("contacts.remove")}: ${shownName(p.person)}`}
                    onClick={() =>
                      openSheet({ _tag: "ConfirmRemoveContact", personId: p.person.id, name: shownName(p.person) })
                    }
                  />
                </span>
              }
            />
          ))
        )}
      </SettingsGroup>
    </>
  )
}
