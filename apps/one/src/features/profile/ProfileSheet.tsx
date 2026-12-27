// Port of apps/web/src/features/conversation/profile.ts: a person's or Bot's profile, as in chat apps: big photo,
// name and presence, actions, details, Groups in common. The body only: SheetHost frames it.
import {
  isCapped,
  botDot,
  botStateWords,
  customOf,
  isBlockedByMe,
  mayOpenBotChat,
  isContact,
  personById,
  presenceOf,
  sameId,
  shownName,
  statusWords,
  type Store,
} from "@nawah/client"
import type { BotWithStatus, GroupRole, PersonWithStatus } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { Link, One } from "one"
import type { ReactNode } from "react"
import { type AppRoute, conversationHref, groupHref, navigate, useAppRoute } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { TemplateNotice } from "../bot/TemplateNotice.tsx"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotBadge, cn, Icon, type IconName, useToast } from "../../ui/index.ts"
import { homePlace } from "../bot/home.ts"
import { BotAvatar, GroupAvatar, PersonAvatar, photoKey } from "../shell/avatars.tsx"
import { openStories, useNow } from "../stories/data.ts"
import { Ringed } from "../stories/parts.tsx"
import { ProfileStories } from "../stories/StoriesPage.tsx"
import { ownerRing } from "@nawah/client"

type Row =
  | { readonly kind: "person"; readonly p: PersonWithStatus; readonly role: GroupRole }
  | { readonly kind: "bot"; readonly b: BotWithStatus }

/** Anyone in a loaded conversation or my Bots (web `memberRow`); the role is the open Group's. */
const memberRow = (store: Store, route: AppRoute, id: string): Row | null => {
  const groupId = route._tag === "Group" || route._tag === "Room" ? route.groupId : null
  const roles = groupId ? (store.groups[groupId]?.members ?? []) : []
  for (const view of Object.values(store.conversations)) {
    const p = view.members.people.find((m) => sameId(m.person.id, id))
    if (p) return { kind: "person", p, role: roles.find((r) => sameId(r.memberId, id))?.role ?? "member" }
    const b = view.members.bots.find((m) => sameId(m.bot.id, id))
    if (b) return { kind: "bot", b }
  }
  const b = store.bots.find((m) => sameId(m.bot.id, id))
  if (b) return { kind: "bot", b }
  // Someone from my Contacts or Blocked people, with no conversation loaded.
  const p = personById(store, id)
  return p ? { kind: "person", p, role: "member" } : null
}

/** A full-width action under the details: Remove contact, Block (red) or Unblock. */
const ActionRow = ({
  icon,
  label,
  onClick,
  danger = true,
}: {
  icon: IconName
  label: string
  onClick: () => void
  danger?: boolean
}) => (
  <li className="border-b border-[var(--rule)] last:border-b-0">
    <button
      type="button"
      className={cn(
        "flex w-full items-center gap-3 px-4 py-3 text-start text-[15px] transition hover:bg-[var(--hover)]",
        danger ? "text-[var(--danger)]" : "text-[var(--accent)]",
      )}
      onClick={onClick}
    >
      <Icon name={icon} size={18} />
      {label}
    </button>
  </li>
)

/** A round action with its label under it. */
const Action = ({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) => (
  <button
    type="button"
    className="group flex w-20 flex-col items-center gap-1.5 text-xs text-[var(--ink-2)]"
    onClick={onClick}
  >
    <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--ink)] transition group-hover:bg-[var(--hover)]">
      <Icon name={icon} size={20} />
    </span>
    {label}
  </button>
)

/** One detail: a small label over its value. */
const Detail = ({ label, children, dir = "auto" }: { label: string; children: ReactNode; dir?: "auto" | "ltr" }) => (
  <div className="px-4 py-2.5">
    <p className="text-xs text-[var(--muted)]">{label}</p>
    <p dir={dir} className="truncate text-[15px]">
      {children}
    </p>
  </div>
)

export const ProfileSheet = ({ id }: { id: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const route = useAppRoute()
  const toast = useToast()
  const now = useNow()
  const row = memberRow(store, route, id)
  if (!row) return <p className="p-6 text-center text-sm text-[var(--muted)]">{t("profile.gone")}</p>
  const me = store.me?.person.id
  const person = row.kind === "person" ? row.p : null
  const bot = row.kind === "bot" ? row.b : null
  const subject = person?.person ?? bot!.bot
  const dot = person ? presenceOf(store, person) : botDot(store, bot!)
  const custom = person ? customOf(store, person) : null
  const open = (f: () => Promise<{ readonly id: string }>) => () =>
    void f().then(
      (c) => {
        openSheet(null)
        void navigate(conversationHref(c.id))
      },
      (e: Error) => toast(e.message),
    )
  const message = person
    ? sameId(person.person.id, me)
      ? null
      : open(() => session.call("chats.open", { personId: person.person.id }))
    : mayOpenBotChat(bot!.bot, me)
      ? open(() => session.call("bots.openChat", { botId: bot!.bot.id }))
      : null
  const owner = bot ? memberRow(store, route, bot.bot.ownerId) : null
  const common =
    person && !sameId(person.person.id, me)
      ? Object.values(store.groups).filter((g) => g.members.some((m) => sameId(m.memberId, person.person.id)))
      : []
  const key = bot?.bot.avatar ? null : photoKey(subject)
  // Someone else (never me, never a Bot): Contacts and blocking apply.
  const other = person && !sameId(person.person.id, me) ? person.person : null
  const contact = other !== null && isContact(store, other.id)
  const blocked = other !== null && isBlockedByMe(store, other.id)
  // Someone with stories: a ring around the photo, and a tap on it opens them (not the photo).
  const ring = person ? ownerRing(store, person.person.id, now) : null
  const avatar = person ? (
    <Ringed
      tone={ring}
      size={112}
      render={(s) => <PersonAvatar person={person.person} size={s} dot={ring ? null : dot} />}
    />
  ) : (
    <BotAvatar bot={bot!.bot} size={112} live dot={dot} />
  )
  const copy = () =>
    void One.Clipboard.setString(`@${subject.handle}`).then(
      () => toast(t("common.copied")),
      () => toast(t("copyFailed")),
    )
  return (
    <div data-profile={id} className="flex flex-col gap-4 pb-5 select-text">
      <div className="flex flex-col items-center gap-1 px-5 pt-6 text-center">
        {ring && person ? (
          <button
            type="button"
            aria-label={t("story.open", { name: shownName(person.person) })}
            className="rounded-full transition hover:opacity-90"
            onClick={() => {
              openSheet(null)
              openStories(person.person.id, { only: true })
            }}
          >
            {avatar}
          </button>
        ) : key ? (
          <button
            type="button"
            aria-label={t("settings.viewPhoto")}
            className="rounded-full transition hover:opacity-90"
            onClick={() => openSheet({ _tag: "PhotoView", key, name: subject.displayName })}
          >
            {avatar}
          </button>
        ) : (
          avatar
        )}
        <h3 className="mt-3 flex max-w-full items-center gap-1.5 text-xl font-semibold">
          <span dir="auto" className="truncate">
            {person ? shownName(person.person) : subject.displayName}
          </span>
          {bot ? <BotBadge /> : null}
        </h3>
        <p className="text-sm text-[var(--muted)]">
          {person
            ? statusWords(store, person, Date.now())
            : botStateWords(dot, (store.botStatus[bot!.bot.id] ?? bot!.status).detail)}
        </p>
      </div>
      <div className="flex justify-center gap-2">
        {message && !blocked ? (
          <Action
            icon="chat"
            label={bot && !sameId(bot.bot.ownerId, me) ? t("botProfile.openChat") : t("members.message")}
            onClick={message}
          />
        ) : null}
        {other ? (
          <Action
            icon={contact ? "userCheck" : "userPlus"}
            label={t(contact ? "contacts.edit" : "contacts.add")}
            onClick={() => openSheet({ _tag: "EditContact", personId: other.id })}
          />
        ) : null}
        <Action icon="copy" label={t("profile.copy")} onClick={copy} />
      </div>
      <div className="mx-4 divide-y divide-[var(--rule)] rounded-xl bg-[var(--surface-2)]">
        <Detail label={t("profile.username")} dir="ltr">
          <span className="text-[var(--accent)]">@{subject.handle}</span>
        </Detail>
        {person?.person.contact?.name && person.person.contact.name !== person.person.displayName ? (
          <Detail label={t("contacts.theirName")}>{person.person.displayName}</Detail>
        ) : null}
        {custom ? (
          <Detail label={t("profile.status")}>{`${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()}</Detail>
        ) : null}
        {row.kind === "person" && row.role !== "member" ? (
          <Detail label={t("profile.role")}>{t(`role.${row.role}`)}</Detail>
        ) : null}
        {bot && owner?.kind === "person" ? (
          <Detail label={t("profile.owner")}>{owner.p.person.displayName}</Detail>
        ) : null}
        {bot ? <Detail label={t("bs.runsOn")}>{homePlace(store, bot.bot)}</Detail> : null}
        {person ? (
          <Detail label={t("profile.joined")}>
            {new Date(person.person.createdAt).toLocaleDateString(intlTag(), { month: "long", year: "numeric" })}
          </Detail>
        ) : null}
      </div>
      {bot ? (
        <div className="mx-4 empty:hidden">
          <TemplateNotice bot={store.bots.find((b) => sameId(b.bot.id, id))?.bot ?? bot.bot} />
        </div>
      ) : null}
      {person && store.server.rules.stories ? (
        <div className="mx-4">
          <ProfileStories owner={{ _tag: "person", personId: person.person.id }} />
        </div>
      ) : null}
      {common.length > 0 ? (
        <section aria-label={t("profile.groups")} className="mx-4">
          <h4 className="px-1 pb-1.5 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">
            {`${t("profile.groups")} — ${common.length.toLocaleString()}`}
          </h4>
          <ul className="overflow-hidden rounded-xl bg-[var(--surface-2)]">
            {common.map((g) => (
              <li key={g.group.id}>
                <Link
                  href={groupHref(g.group.id) as never}
                  className="flex items-center gap-3 px-3 py-2 transition hover:bg-[var(--hover)]"
                  onClick={() => openSheet(null)}
                >
                  <GroupAvatar group={g.group} size={36} />
                  <span dir="auto" className="min-w-0 flex-1 truncate text-[15px]">
                    {g.group.name}
                  </span>
                  {isCapped(g) ? null : (
                    <span className="text-xs text-[var(--muted)]">
                      {t("group.members", { count: g.members.length })}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {other ? (
        <ul aria-label={t("profile.title")} className="mx-4 overflow-hidden rounded-xl bg-[var(--surface-2)]">
          {contact ? (
            <ActionRow
              icon="trash"
              label={t("contacts.remove")}
              onClick={() => openSheet({ _tag: "ConfirmRemoveContact", personId: other.id, name: shownName(other) })}
            />
          ) : null}
          <ActionRow
            icon="ban"
            danger={!blocked}
            label={t(blocked ? "blocked.unblock" : "blocked.block")}
            onClick={() =>
              openSheet({ _tag: "ConfirmBlock", personId: other.id, name: shownName(other), block: !blocked })
            }
          />
        </ul>
      ) : null}
    </div>
  )
}
