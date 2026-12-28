import { homeRowTitle } from "@nawah/client"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn } from "../../ui/index.ts"
import { RowPhoto } from "../shell/ChatRow.tsx"
import { type Insets, TalkSpace } from "./Talk.tsx"
import { BackPill, TopBar } from "./topbar.tsx"

/** Bubbles where the messages will be. */
const SHAPES = ["h-11 w-3/5", "h-11 w-2/5", "h-17 w-1/2 ms-auto", "h-22 w-2/3", "h-11 w-1/3 ms-auto"]

/** `quiet`: for the moment a page takes to be drawn. It isn't loading, and a screen reader would say so at every chat. */
export const TalkSkeleton = ({ insets, quiet = false }: { insets: Insets; quiet?: boolean }) => (
  <TalkSpace insets={insets}>
    <div
      {...(quiet ? { "aria-hidden": true } : { role: "status", "aria-label": t("talk.loadingMessages") })}
      className="mt-auto flex flex-col gap-2"
    >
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

/** The bar of a chat that hasn't loaded: its photo and name, from the chat list. What can be done in it, and whether I may
 *  write, is known once it is here: no button and no message box that would go again. */
TalkSkeleton.Bar = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const row = store.home.find((r) =>
    r.type === "group" ? r.singleRoomConversationId === conversationId : r.conversation.id === conversationId,
  )
  return (
    <TopBar
      back={<BackPill />}
      title={
        <>
          {row ? (
            <span aria-hidden="true" className="flex shrink-0 ps-1">
              <RowPhoto row={row} now={Date.now()} size={36} />
            </span>
          ) : null}
          <h1 dir="auto" className="m-0 min-w-0 flex-1 truncate ps-1 text-name font-semibold">
            {row ? homeRowTitle(row) : ""}
          </h1>
        </>
      }
      actions={null}
    />
  )
}
