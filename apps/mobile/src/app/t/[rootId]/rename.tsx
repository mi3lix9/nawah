import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { toast } from "../../../components/toast.tsx"
import { Button, ErrorText, Field } from "../../../components/ui.tsx"
import { useActions } from "../../../features/conversation/hooks.ts"
import { findMessage, threadName, threadTitleInput } from "../../../features/conversation/logic.ts"
import { Sheet } from "../../../features/group/sheet.tsx"
import { t } from "../../../i18n/index.ts"

/** Rename a thread (any member). Empty clears the name; the header then shows the root's first line. */
export default function RenameThread() {
  const session = useSession()
  const actions = useActions()
  const { rootId } = useLocalSearchParams<{ rootId: string }>()
  const root = findMessage(useSessionState().store, rootId)
  const [value, setValue] = useState(root?.threadTitle ?? "")
  const [busy, setBusy] = useState(false)
  const input = threadTitleInput(value)
  const save = () => {
    if (busy || "error" in input) return
    setBusy(true)
    session.call("threads.rename", { rootMessageId: rootId as never, title: input.title as never }).then(
      (m) => (actions.upsert(m), router.back()),
      (e: Error) => (toast(e.message), setBusy(false)),
    )
  }
  return (
    <Sheet title={t("thread.rename")}>
      <Field
        label={t("thread.name")}
        placeholder={root ? threadName({ ...root, threadTitle: null }, "") : ""}
        maxLength={121}
        autoFocus
        value={value}
        onChangeText={setValue}
        onSubmitEditing={save}
        returnKeyType="done"
      />
      {"error" in input ? <ErrorText>{input.error}</ErrorText> : null}
      <Button label={t("common.save")} disabled={busy || "error" in input} onPress={save} />
    </Sheet>
  )
}
