import { useParams } from "one"
import { ScreenTitle } from "../../src/app/ScreenTitle.tsx"
import { ThreadPanel } from "../../src/features/thread/ThreadPanel.tsx"
import { t } from "../../src/i18n.ts"

// Native pushes a thread as its own screen (`openThread`); the web shows threads in the shell's side panel.
export default function ThreadRoute() {
  const rootId = useParams<{ rootId: string }>().rootId ?? ""
  return (
    <>
      <ScreenTitle title={t("title.thread")} />
      <ThreadPanel rootId={rootId} />
    </>
  )
}
