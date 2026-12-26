import { homeRowTitle } from "@nawah/client"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn } from "../../ui/index.ts"
import { type Insets, TalkSpace } from "./Talk.tsx"
import { BackPill, TopBar } from "./topbar.tsx"

/** Bubbles where the messages will be. */
const SHAPES = ["h-11 w-3/5", "h-11 w-2/5", "h-17 w-1/2 ms-auto", "h-22 w-2/3", "h-11 w-1/3 ms-auto"]

export const TalkSkeleton = ({ insets }: { insets: Insets }) => (
  <TalkSpace insets={insets}>
    <div role="status" aria-label={t("talk.loadingMessages")} className="mt-auto flex flex-col gap-2">
      {SHAPES.map((shape) => (
        <div
          key={shape}
          aria-hidden="true"
          className={cn("max-w-100 animate-pulse rounded-bubble bg-bubble opacity-70", shape)}
        />
      ))}
    </div>
  </TalkSpace>
)

/** The bar of a chat that hasn't loaded: its name, from the chat list. */
TalkSkeleton.Bar = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const row = store.home.find((r) =>
    r.type === "group" ? r.singleRoomConversationId === conversationId : r.conversation.id === conversationId,
  )
  return (
    <TopBar
      back={<BackPill />}
      title={
        <h1 dir="auto" className="m-0 min-w-0 flex-1 truncate ps-1 text-name font-semibold">
          {row ? homeRowTitle(row) : ""}
        </h1>
      }
      actions={null}
    />
  )
}
