// iOS: the conversation's native Stack header (title, the web top bar's sub line, its actions on the right),
// plus what the web's header opens in place: the Threads list as a sheet, the search field under the header.
import { botStateFor } from "@nawah/client"
import {
  shownName,
  statusWords,
  botStateWords,
  type ConversationView,
  customOf,
  presenceOf,
  presenceWords,
  runningTurn,
  sameId,
  can,
} from "@nawah/client"
import { Stack } from "one"
import { ownTopBar } from "../../app/chrome.ts"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, IconButton, Sheet, useToast } from "../../ui/index.ts"
import { botOfChat, isBotThreads } from "../bot/mode.ts"
import { ThreadsList, toggleThreads, useFreshThreads } from "../thread/threads.tsx"
import { useOpenThreadName } from "./Header.tsx"
import { SearchField } from "./Search.tsx"
import { focusComposer } from "./composer/send.ts"

/** Android draws the web's top bar instead (../../app/chrome.ts): only the native toolbar is hidden. */
export const NativeHeader = ({ view }: { view: ConversationView }) =>
  ownTopBar ? <Stack.Screen options={{ headerShown: false }} /> : <IosHeader view={view} />

const IosHeader = ({ view }: { view: ConversationView }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const crumb = useOpenThreadName()
  const threadsOpen = useUi((u) => u.threadsPanel?.conversationId === view.conversation.id)
  const searching = useUi((u) => u.search?.conversationId === view.conversation.id)
  const fresh = useFreshThreads(view.conversation.id)
  const c = view.conversation
  const group = c.kind === "room" && c.groupId ? store.groups[c.groupId] : undefined
  const room = group?.rooms.find((r) => r.room.conversationId === c.id)?.room
  const single = group?.rooms.length === 1
  const bot = c.kind === "bot-chat" ? botOfChat(store, c.id) : undefined
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))

  let title: string
  let sub: string
  if (bot) {
    const status = botStateFor(store, bot.bot.id) ?? bot.status
    // A threads-mode Bot chat with a thread open: the thread's name, the Bot's state under it.
    title = isBotThreads(store, c.id) && crumb ? crumb : bot.bot.displayName
    sub = botStateWords(status.state, status.detail)
  } else if (c.kind === "room") {
    title = single && group ? group.group.name : (room?.name ?? t("room"))
    sub = single
      ? t("group.members", { count: view.members.people.length })
      : [group?.group.name, room?.topic].filter(Boolean).join(" · ")
  } else {
    const presence = other ? presenceOf(store, other) : "offline"
    const custom = other ? customOf(store, other) : null
    title = other ? shownName(other.person) : t("home.chat")
    sub = [
      other ? statusWords(store, other, Date.now()) : presenceWords(presence),
      custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
    ]
      .filter(Boolean)
      .join(" · ")
  }

  const mine = bot !== undefined && sameId(bot.bot.ownerId, store.me?.person.id)
  const turn = bot ? runningTurn(store.messages[c.id] ?? [], bot.bot.id) : null
  const actions = bot ? (
    <>
      {isBotThreads(store, c.id) ? (
        <>
          <IconButton
            label={t("header.newThread")}
            icon="plus"
            onClick={() => {
              setUi({ threadRootId: null, botDrawer: false, startingThread: c.id })
              focusComposer(c.id)
            }}
          />
          <IconButton
            label={t("threads.title")}
            icon="sidebar"
            onClick={() => setUi((u) => ({ botDrawer: !u.botDrawer }))}
          />
        </>
      ) : mine ? (
        <IconButton
          label={t("botChat.newConversation")}
          icon="edit"
          disabled={turn !== null}
          onClick={() =>
            session.call("bots.newConversation", { conversationId: c.id as never }).then(
              () => focusComposer(c.id),
              (e: Error) => toast(e.message),
            )
          }
        />
      ) : null}
      <IconButton
        label={mine ? t("title.botSettings") : t("profile.title")}
        icon="more"
        onClick={() =>
          openSheet(mine ? { _tag: "BotSettings", botId: bot.bot.id } : { _tag: "Profile", id: bot.bot.id })
        }
      />
    </>
  ) : (
    <>
      <span className="relative inline-flex">
        <IconButton label={t("threads.title")} icon="thread" onClick={() => toggleThreads(c.id)} />
        {fresh ? (
          <span aria-hidden="true" className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--accent)]" />
        ) : null}
      </span>
      {c.kind === "room" ? (
        <IconButton
          label={t("members.toggle", { count: view.members.people.length + view.members.bots.length })}
          icon="users"
          onClick={() => setUi((u) => ({ membersPeek: !u.membersPeek }))}
        />
      ) : null}
      <IconButton
        label={room ? t("search.room", { room: room.name }) : t("search.chat")}
        icon="search"
        onClick={() => setUi({ search: { conversationId: c.id, query: "", results: null, open: true } })}
      />
      {c.kind === "room" && group ? (
        <IconButton
          label={single ? t("settings.title") : t("roomSettings")}
          icon="more"
          onClick={() =>
            openSheet(
              room && !single && (can(group.myPermissions, "ManageRooms") || can(group.myPermissions, "ManageRoles"))
                ? { _tag: "RoomSettings", groupId: group.group.id, roomId: room.id, fromGroup: false }
                : { _tag: "GroupSettings", groupId: group.group.id },
            )
          }
        />
      ) : null}
    </>
  )

  return (
    <>
      <Stack.Screen options={{ title, headerSubtitle: sub }}>
        <Stack.Toolbar placement="right" asChild>
          <div className="flex items-center gap-0.5">{actions}</div>
        </Stack.Toolbar>
      </Stack.Screen>
      {searching ? (
        <div className={cn("relative h-12 shrink-0 border-b border-[var(--rule)] bg-[var(--bg)]")}>
          <SearchField conversationId={c.id} label={room ? t("search.room", { room: room.name }) : t("search.chat")} />
        </div>
      ) : null}
      <Sheet label={t("threads.title")} open={threadsOpen} onCancel={() => setUi({ threadsPanel: null })}>
        <div className="flex max-h-[80vh] flex-col">
          <ThreadsList conversationId={c.id} roomName={single ? null : (room?.name ?? null)} />
        </div>
      </Sheet>
    </>
  )
}
