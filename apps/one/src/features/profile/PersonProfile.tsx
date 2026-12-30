// Who a person is and what I can do with them: on a page of its own, and in a sheet over a chat.
import {
  canReport,
  customOf,
  isBlockedByMe,
  isContact,
  MUTE_CHOICES,
  type MuteFor,
  ownerRing,
  personById,
  presenceOf,
  rowMuted,
  sameId,
  shownName,
  statusWords,
  type Store,
} from "@nawah/client"
import type { GroupRole, PersonWithStatus } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { One } from "one"
import { type ReactNode, useEffect, useState } from "react"
import { conversationHref, groupHref, navigate, openSide, useAppRoute, withSide } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, press, Row, RowGroup, Section, type Tile, Tiles, useToast } from "../../ui/index.ts"
import { usePersonActions } from "../contacts/actions.ts"
import { loadContactsList } from "../privacy/actions.ts"
import { GroupAvatar, PersonAvatar, photoKey } from "../shell/avatars.tsx"
import { openFindIn } from "../shell/findState.ts"
import { openReport } from "../reports/open.ts"
import { useRowActions } from "../shell/rowActions.ts"
import { openStories, useNow } from "../stories/data.ts"
import { Ringed } from "../stories/parts.tsx"
import { chatRowWith } from "./chat.ts"
import { ProfileStories } from "../stories/StoryGrid.tsx"

/** Someone from any list I have: a chat, a Room, my Contacts, those I blocked. */
export const findPerson = (store: Store, id: string): PersonWithStatus | null => {
  for (const view of Object.values(store.conversations)) {
    const p = view.members.people.find((m) => sameId(m.person.id, id))
    if (p) return p
  }
  return personById(store, id) ?? store.people[id] ?? null
}

/** `null` while they are looked for, "gone" when nobody here has that id. */
export const usePerson = (
  id: string,
): { readonly person: PersonWithStatus | null | "gone" | "failed"; readonly retry: () => void } => {
  const session = useSession()
  const { store, chats } = useSessionState()
  const known = findPerson(store, id)
  const [asked, setAsked] = useState<"gone" | "failed" | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    setAsked(null)
    if (findPerson(session.getState().store, id)) return
    let live = true
    // A link to a profile, opened before my lists came: my Contacts have them, or nobody I can see.
    loadContactsList(session).then(
      () => live && setAsked("gone"),
      () => live && setAsked("failed"),
    )
    return () => {
      live = false
    }
  }, [session, id, tries])
  // My chats know people too: nobody is gone before they came.
  const other = asked === "gone" && chats !== "ready" ? (chats === "failed" ? "failed" : null) : asked
  const retry = () => {
    if (chats === "failed") session.reload()
    setTries((n) => n + 1)
  }
  return { person: known ?? other, retry }
}

export const copyHandle = (handle: string, toast: (text: string) => void) =>
  void One.Clipboard.setString(`@${handle}`).then(
    (ok) => toast(ok === false ? t("copyFailed") : t("common.copied")),
    () => toast(t("copyFailed")),
  )

/** The photo, the name and one line under it, in the middle. */
export const Hero = ({
  photo,
  name,
  tag,
  sub,
  onPhoto,
  photoLabel,
}: {
  photo: ReactNode
  name: string
  tag?: ReactNode
  sub: ReactNode
  onPhoto?: (() => void) | undefined
  photoLabel?: string
}) => (
  <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
    {onPhoto ? (
      <button type="button" className={cn("m-2 flex rounded-pill", press)} onClick={onPhoto}>
        <span className="sr-only">{photoLabel}</span>
        {photo}
      </button>
    ) : (
      <span className="m-2 flex">{photo}</span>
    )}
    {/* As wide as the sheet: a box that shrinks to its text counts one line of it (Android). */}
    <h2 className="m-0 flex w-full items-center justify-center gap-2 text-title leading-tight font-bold">
      <span dir="auto" className="min-w-0 text-center wrap-anywhere">
        {name}
      </span>
      {tag}
    </h2>
    {sub ? <p className="m-0 max-w-full text-sub wrap-anywhere text-muted">{sub}</p> : null}
  </div>
)

const SIZE = 108

export const PersonProfile = ({
  p,
  role = null,
  beside = false,
}: {
  p: PersonWithStatus
  role?: GroupRole | null
  /** In our chat: what it holds is here, and Message isn't. */
  beside?: boolean
}) => {
  const rows = useRowActions()
  const { store } = useSessionState()
  const toast = useToast()
  const act = usePersonActions()
  const route = useAppRoute()
  const now = useNow()
  const { person } = p
  const me = sameId(person.id, store.me?.person.id)
  const name = shownName(person)
  const contact = isContact(store, person.id)
  const blocked = isBlockedByMe(store, person.id)
  /** Our chat, when there is one: what it holds, and how much it tells me. */
  const chat = me ? null : chatRowWith(store, person.id)
  const custom = customOf(store, p)
  const ring = blocked ? null : ownerRing(store, person.id, now)
  const key = photoKey(person)
  const common = me
    ? []
    : Object.values(store.groups).filter((g) => g.members.some((m) => sameId(m.memberId, person.id)))
  const go = (f: () => void) => () => {
    openSheet(null)
    f()
  }
  const story = go(() => openStories(person.id, { only: true }))
  const seePhoto = () => openSheet({ _tag: "PhotoView", key, name, color: person.avatarColor })
  const askBlock = (block: boolean) => openSheet({ _tag: "ConfirmBlock", personId: person.id, name, block })
  const muted = chat !== null && rowMuted(chat, now)
  const ofChat: ReadonlyArray<Tile> =
    chat === null
      ? []
      : [
          {
            icon: muted ? "bell" : "bellOff",
            label: t(muted ? "mute.unmute" : "mute.title"),
            onClick: () => rows.mute([chat], null),
            ...(muted
              ? {}
              : {
                  menu: {
                    items: MUTE_CHOICES.map((c) => ({ value: c, label: t(`mute.${c}`) })),
                    onPick: (c: string) => rows.mute([chat], c as MuteFor),
                  },
                }),
          },
          { icon: "search", label: t("details.search"), onClick: () => openFindIn(chat.conversation.id) },
        ]
  const tiles: ReadonlyArray<Tile> = [
    ...(me || beside
      ? beside
        ? ofChat
        : []
      : [{ icon: "chat" as const, label: t("prof.message"), main: true, onClick: () => void act.message(person.id) }]),
    ...(ring ? [{ icon: "play" as const, label: t("prof.story"), onClick: story }] : []),
    ...(me
      ? []
      : contact
        ? [
            {
              icon: "edit" as const,
              label: t("prof.name"),
              onClick: () => openSheet({ _tag: "EditContact", personId: person.id }),
            },
          ]
        : [{ icon: "userPlus" as const, label: t("prof.add"), onClick: () => void act.add(p) }]),
  ]
  // Nothing of theirs is left to see or to press.
  if (person.deleted)
    return (
      <div data-profile={person.id}>
        <Hero name={name} sub={statusWords(store, p, now)} photo={<PersonAvatar person={person} size={SIZE} />} />
      </div>
    )
  return (
    <div data-profile={person.id} className="flex flex-col gap-2 select-text">
      <Hero
        name={name}
        sub={blocked ? t("prof.isBlocked") : statusWords(store, p, Date.now())}
        onPhoto={ring ? story : seePhoto}
        photoLabel={t(ring ? "prof.seeStory" : "prof.photo")}
        photo={
          <Ringed
            tone={ring}
            size={SIZE}
            render={(s) => <PersonAvatar person={person} size={s} dot={blocked ? null : presenceOf(store, p)} />}
          />
        }
      />
      {blocked ? (
        <div className="flex justify-center pb-2">
          <Button variant="main" onClick={() => askBlock(false)}>
            {t("prof.unblock")}
          </Button>
        </div>
      ) : (
        <Tiles tiles={tiles} />
      )}
      <RowGroup>
        <Row
          icon="copy"
          label={t("prof.handle")}
          value={iso(`@${person.handle}`)}
          flat
          onClick={() => copyHandle(person.handle, toast)}
        />
        <Row icon="eye" label={t("prof.photo")} onClick={seePhoto} />
        {chat ? (
          <>
            <Row
              icon="image"
              label={t("media.shared")}
              onClick={() => {
                openSheet(null)
                // Beside this page, or beside the chat itself.
                if (route._tag === "Person") openSide({ _tag: "media" })
                else void navigate(withSide(conversationHref(chat.conversation.id), { _tag: "media" }))
              }}
            />
            {beside ? (
              <Row icon="pin" label={t("talk.pinnedMessages")} onClick={() => openSide({ _tag: "pins" })} />
            ) : null}
          </>
        ) : null}
      </RowGroup>
      {store.server.rules.stories && !blocked ? (
        <ProfileStories owner={{ _tag: "person", personId: person.id }} />
      ) : null}
      {common.length > 0 ? (
        <Section title={t("prof.shared")}>
          <RowGroup>
            {common.map(({ group }) => (
              <Row
                key={group.id}
                lead={<GroupAvatar group={group} size={36} />}
                label={<bdi>{group.name}</bdi>}
                onClick={go(() => void navigate(groupHref(group.id)))}
              />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      <RowGroup>
        {chat ? (
          <Row
            icon={chat.level === "nothing" ? "bellOff" : "bell"}
            label={t("level.title")}
            value={t(`level.${chat.level}`)}
            onClick={() =>
              openSheet({
                _tag: "ChatLevel",
                chat: { _tag: "Conversation", id: chat.conversation.id },
                name,
              })
            }
          />
        ) : null}
        {person.contact?.name && person.contact.name !== person.displayName ? (
          <Row icon="user" label={t("prof.theirName")} value={<bdi>{person.displayName}</bdi>} />
        ) : null}
        {custom && !blocked ? (
          <Row icon="smile" label={t("profile.status")} value={`${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()} />
        ) : null}
        {role && role !== "member" ? <Row icon="shield" label={t("profile.role")} value={t(`role.${role}`)} /> : null}
        <Row
          icon="clock"
          label={t("profile.joined")}
          value={new Date(person.createdAt).toLocaleDateString(intlTag(), { month: "long", year: "numeric" })}
        />
      </RowGroup>
      {me || (!contact && blocked) ? null : (
        <RowGroup>
          {contact ? (
            <Row icon="trash" tone="danger" label={t("con.remove")} onClick={() => act.remove(person)} />
          ) : null}
          {blocked ? null : <Row icon="ban" tone="danger" label={t("con.block")} onClick={() => askBlock(true)} />}
        </RowGroup>
      )}
      {canReport(store, person.id) ? (
        <RowGroup>
          <Row
            icon="flag"
            tone="danger"
            label={t("report.do")}
            onClick={() => openReport({ kind: "person", id: person.id }, { name, person: { id: person.id, name } })}
          />
          {store.reports?.reviewer ? (
            <Row
              icon="shield"
              label={t("report.record")}
              onClick={() => openSheet({ _tag: "PersonSafety", id: person.id, name })}
            />
          ) : null}
        </RowGroup>
      ) : null}
    </div>
  )
}

/** Their role in the Group that is open. */
export const useRoleHere = (id: string): GroupRole | null => {
  const route = useAppRoute()
  const { store } = useSessionState()
  const group = "groupId" in route ? store.groups[route.groupId] : undefined
  return group?.members.find((m) => sameId(m.memberId, id))?.role ?? null
}
