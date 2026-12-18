// iOS (Android: below): a thread pushed as its own screen (/t/[rootId]): the native header names it and carries its "…" menu;
// the stack's Back (and the edge swipe) closes it.
import { Stack } from "one"
import { insets, ownTopBar } from "../../app/chrome.ts"
import { threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { findRoot } from "./actions.ts"
import { ThreadPanel } from "./ThreadPanel.tsx"
import { ThreadMenuButton } from "./threads.tsx"

export const ThreadScreen = ({ rootId }: { rootId: string }) =>
  ownTopBar ? (
    // Android: the web's thread header (name, "…", ✕ pops the screen), clear of the system bars (app/chrome.ts).
    <div className="flex min-h-0 flex-1 flex-col" style={insets}>
      <Stack.Screen options={{ headerShown: false }} />
      <ThreadPanel rootId={rootId} />
    </div>
  ) : (
    <IosThreadScreen rootId={rootId} />
  )

const IosThreadScreen = ({ rootId }: { rootId: string }) => {
  const { store } = useSessionState()
  const root = findRoot(store, rootId)
  return (
    <>
      <Stack.Screen
        options={{
          title: (root && threadName(root)) || (root?.kind === "bot-reply" ? t("thread.task") : t("title.thread")),
        }}
      >
        <Stack.Toolbar placement="right" asChild>
          {root ? <ThreadMenuButton root={root} /> : <span />}
        </Stack.Toolbar>
      </Stack.Screen>
      <ThreadPanel rootId={rootId} />
    </>
  )
}
