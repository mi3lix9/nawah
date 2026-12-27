// Picking people (and Bots, and roles) from a Group in a sheet: found by name, drawn a part at a time.
import { type GroupView, knownMembers } from "@nawah/client"
import type { Role } from "@nawah/contracts"
import { useMemo, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { BotTag, Empty, Failed, Row, RowGroup, SearchPill, Section, SkeletonRows } from "../../../ui/index.ts"
import { MemberFace } from "../MemberFace.tsx"
import { type Member, memberItems, memberRows } from "../memberList.ts"
import { isLarge, useMemberPages, useMembers, useWanted } from "../members.ts"
import { RoleDot } from "../RoleDot.tsx"

const PART = 40

/** Every member by name; `keep` leaves some out. A large Group's come from the server as they are looked for. */
export const useMemberRows = (view: GroupView, find: string, keep: (m: Member) => boolean = () => true) => {
  const { store } = useSessionState()
  const large = isLarge(view)
  const all = useMembers(view)
  const pages = useMemberPages(view, find, large)
  const members = large ? (pages.found?.people ?? null) : all.members
  const rows = useMemo(
    () =>
      members ? memberRows(memberItems(store, members, knownMembers(store, view.group.id), [], large ? "" : find)) : [],
    // Of the store it reads only who is here, which a picker doesn't show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [members, view.members, store.pageMembers[view.group.id], large, find],
  )
  return {
    rows: rows.filter(keep),
    loading: members === null,
    failed: large ? pages.failed : all.failed,
    retry: large ? pages.retry : all.retry,
    /** Fetches more of a large Group; null: everyone is here. */
    more: large && pages.found?.next ? pages.loadMore : null,
  }
}

/** These members, once they are loaded. */
export const useMembersById = (view: GroupView, ids: ReadonlyArray<string>) => {
  const { store } = useSessionState()
  const { members } = useMembers(view)
  const waiting = useWanted(view, ids)
  const wanted = new Set(ids)
  const rows =
    members === null
      ? []
      : memberRows(
          memberItems(
            store,
            {
              people: members.people.filter((p) => wanted.has(p.person.id)),
              bots: members.bots.filter((b) => wanted.has(b.bot.id)),
            },
            knownMembers(store, view.group.id),
            [],
          ),
        )
  return { rows, loading: members === null || waiting }
}

export const PeoplePick = ({
  view,
  roles = [],
  keep,
  picked,
  onToggle,
}: {
  view: GroupView
  /** Offered above the people. */
  roles?: ReadonlyArray<Role>
  keep?: (m: Member) => boolean
  picked: (kind: "role" | "member", id: string) => boolean
  onToggle: (kind: "role" | "member", id: string, on: boolean) => void
}) => {
  const [find, setFind] = useState("")
  const [shown, setShown] = useState(PART)
  const { rows, loading, failed, retry, more } = useMemberRows(view, find, keep)
  const q = find.trim().toLowerCase()
  const some = roles.filter((r) => r.name.toLowerCase().includes(q))
  return (
    <div className="flex flex-col gap-1 pb-2">
      <SearchPill
        label={t("gs.findMember")}
        value={find}
        onChange={(v) => {
          setFind(v)
          setShown(PART)
        }}
      />
      {some.length > 0 ? (
        <Section title={t("gs.roles")}>
          <RowGroup label={t("gs.roles")} className="bg-field">
            {some.map((r) => (
              <Row
                key={r.id}
                lead={<RoleDot role={r} />}
                label={<bdi>{r.name}</bdi>}
                check={picked("role", r.id)}
                onToggle={(on) => onToggle("role", r.id, on)}
              />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      {loading ? (
        failed ? (
          <Failed title={t("gs.membersFailed")} onRetry={retry} />
        ) : (
          <SkeletonRows rows={4} label={t("gs.membersLoading")} />
        )
      ) : rows.length > 0 ? (
        <Section title={t("gs.people")}>
          <RowGroup label={t("gs.people")} className="bg-field">
            {rows.slice(0, shown).map((m) => (
              <Row
                key={m.id}
                lead={<MemberFace m={m} size={36} plain />}
                label={<bdi>{m.name}</bdi>}
                {...(m.kind === "bot" ? { tag: <BotTag /> } : {})}
                check={picked("member", m.id)}
                onToggle={(on) => onToggle("member", m.id, on)}
              />
            ))}
            {rows.length > shown || more ? (
              <Row
                tone="accent"
                label={
                  rows.length > shown
                    ? t("gs.showAll", { count: Math.min(PART, rows.length - shown) })
                    : t("gs.showMore")
                }
                onClick={() => {
                  setShown(shown + PART)
                  if (rows.length < shown + PART) more?.()
                }}
              />
            ) : null}
          </RowGroup>
        </Section>
      ) : some.length === 0 ? (
        <Empty icon="search" title={t("gs.nobody")} text={t("gs.nobodyText")} />
      ) : null}
    </div>
  )
}
