// The top bar of a Room, a Group with one Room, or a chat with a person. A Bot chat's is BotHeader (bot/chat/Header.tsx).
import { type ConversationView, customOf, ownerRing, presenceOf, sameId, shownName, statusWords } from "@nawah/client"
import { useLayout } from "../../app/layout.ts"
import { openGroupSettings } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { Ringed } from "../stories/parts.tsx"
import { ChatMenu, RoomChatMenu, useDetails } from "./ChatMenu.tsx"
import { useTypingWords } from "./message/typing.ts"
import { PinLine } from "./pins/Pins.tsx"
import { BackPill, ChatTitle, RoomGlyph, TopBar } from "./topbar.tsx"

export const ConversationHeader = ({ view }: { view: ConversationView }) => {
  const { store } = useSessionState()
  const short = useLayout().size === "short"
  const c = view.conversation
  const typing = useTypingWords(c.id)
  const details = useDetails(c.kind === "room")
  // A low window keeps its height for the messages: Pinned messages are in the menu.
  const pin = short ? undefined : <PinLine conversationId={c.id} threadRootId={null} />
  if (c.kind === "room") {
    const group = c.groupId ? store.groups[c.groupId] : undefined
    const r = group?.rooms.find((x) => x.room.conversationId === c.id)
    const room = r?.room
    const single = group?.rooms.length === 1
    const name = single && group ? group.group.name : (room?.name ?? t("room"))
    return (
      <TopBar
        back={<BackPill />}
        title={
          <ChatTitle
            avatar={
              single && group ? (
                <GroupAvatar group={group.group} size={36} />
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-accent-soft text-ink-2">
                  <RoomGlyph icon={room?.icon ?? null} kind={room?.kind} size={20} />
                </span>
              )
            }
            name={name}
            sub={
              typing ??
              (single
                ? t("group.members", { count: view.members.people.length })
                : [group?.group.name, room?.topic].filter(Boolean).join(" · "))
            }
            live={typing !== null}
            label={t("details.title")}
            disabled={!group}
            onClick={details}
          />
        }
        pin={pin}
        search={{ conversationId: c.id, label: t("search.room", { room: name }) }}
        actions={
          group && r && !single ? (
            <RoomChatMenu key={r.room.id} view={group} r={r} />
          ) : (
            <ChatMenu
              view={view}
              settings={{
                value: "settings",
                label: t("settings.title"),
                icon: "gear",
                leads: true,
                run: () => group && openGroupSettings(group.group.id),
              }}
            />
          )
        }
      />
    )
  }
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  const presence = other ? presenceOf(store, other) : "offline"
  const custom = other ? customOf(store, other) : null
  return (
    <TopBar
      back={<BackPill />}
      title={
        <ChatTitle
          avatar={
            other ? (
              <Ringed
                tone={ownerRing(store, other.person.id, Date.now())}
                size={36}
                render={(size) => (
                  <PersonAvatar person={other.person} size={size} {...(c.request ? {} : { dot: presence })} />
                )}
              />
            ) : null
          }
          name={other ? shownName(other.person) : t("home.chat")}
          sub={
            typing ??
            // Neither of us knows when the other is here before a request is accepted.
            (c.request && other ? `@${other.person.handle}` : null) ??
            [
              other ? statusWords(store, other, Date.now()) : null,
              custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
            ]
              .filter(Boolean)
              .join(" · ")
          }
          live={typing !== null}
          label={t("profile.title")}
          onClick={details}
        />
      }
      pin={pin}
      search={{ conversationId: c.id, label: t("search.chat") }}
      actions={
        <ChatMenu view={view} settings={{ value: "profile", label: t("profile.title"), icon: "user", run: details }} />
      }
    />
  )
}
