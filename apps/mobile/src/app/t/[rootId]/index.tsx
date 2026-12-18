import { router, Stack, useLocalSearchParams } from "expo-router"
import { ThreadView } from "../../../features/conversation/thread-view.tsx"

/** A thread, stacked over its chat on a phone (web: `features/thread/view.ts`, SPEC §10.3). */
export default function Thread() {
  const { rootId } = useLocalSearchParams<{ rootId: string }>()
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      {/* Switching threads keeps this screen: no new page on the stack for every thread picked. */}
      <ThreadView rootId={rootId} onPick={(id) => router.setParams({ rootId: id })} />
    </>
  )
}
