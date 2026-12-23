// Native: a Group pushed on the stack. A one-room Group is its room; with 2+ rooms, the rooms list. The header's title
// (photo and name) opens Group settings, Telegram-style.
import { homeGroupId } from "@nawah/client"
import { Stack, useParams } from "one"
import { useEffect } from "react"
import { insets, ownTopBar } from "../../../src/app/chrome.ts"
import { useGroupLoad } from "../../../src/app/loads.ts"
import { goHome, openConversationId } from "../../../src/app/nav.ts"
import { NotFoundPane } from "../../../src/app/NotFoundPane.tsx"
import { openSheet } from "../../../src/app/ui.ts"
import { ConversationPane } from "../../../src/features/conversation/ConversationPane.tsx"
import { GroupAvatar } from "../../../src/features/shell/avatars.tsx"
import { RoomsSidebar } from "../../../src/features/shell/RoomsSidebar.tsx"
import { t } from "../../../src/i18n.ts"
import { useSessionState } from "../../../src/session/provider.tsx"

export default function GroupRoute() {
  const groupId = useParams<{ groupId: string }>().groupId ?? ""
  const { missing } = useGroupLoad(groupId)
  const { store } = useSessionState()
  const view = store.groups[groupId]
  const open = openConversationId({ _tag: "Group", groupId }, store, true)
  // A workspace lists its rooms on Home: no second list in between.
  const home = homeGroupId(store) === groupId
  useEffect(() => {
    if (home) goHome()
  }, [home])
  if (missing) return <NotFoundPane />
  return (
    <>
      <Stack.Screen
        options={{
          // Android: the rooms list's own head (photo, name, members, Back) and the room's top bar replace it.
          headerShown: !ownTopBar,
          title: view?.group.name ?? "",
          headerTitle: () =>
            view ? (
              <button
                type="button"
                aria-label={`${view.group.name}, ${t("settings.title")}`}
                className="flex min-w-0 items-center gap-2"
                onClick={() => openSheet({ _tag: "GroupSettings", groupId })}
              >
                <GroupAvatar group={view.group} size={28} />
                <span dir="auto" className="truncate text-[17px] font-semibold text-[var(--ink)]">
                  {view.group.name}
                </span>
              </button>
            ) : null,
        }}
      />
      {open ? (
        <ConversationPane conversationId={open} />
      ) : view && !home ? (
        <div className="flex min-h-0 flex-1 flex-col" style={insets}>
          <RoomsSidebar groupId={groupId} />
        </div>
      ) : null}
    </>
  )
}
