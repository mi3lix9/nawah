import { isRoomName, roomNameInput } from "@nawah/client"
import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { toast } from "../../../components/toast.tsx"
import { Button, Field } from "../../../components/ui.tsx"
import { noPrivate, PrivatePicker } from "../../../features/group/roles.tsx"
import { Chips, Sheet } from "../../../features/group/sheet.tsx"
import { t } from "../../../i18n/index.ts"

/** The web's Add room sheet: a name (kept to a slug as you type), a Section, and Private with who may see it. */
export default function AddRoom() {
  const session = useSession()
  const { id } = useLocalSearchParams<{ id: string }>()
  const view = useSessionState().store.groups[id]
  const sections = view?.sections ?? []
  const [priv, setPriv] = useState(noPrivate)
  const [name, setName] = useState("")
  const [sectionId, setSectionId] = useState("")
  const [busy, setBusy] = useState(false)
  const submit = () => {
    if (busy || !isRoomName(name)) return
    setBusy(true)
    session
      .call("groups.createRoom", {
        groupId: id as never,
        name: name.trim() as never,
        sectionId: (sectionId || null) as never,
        topic: null,
        icon: null,
        ...(priv.on ? { private: { roleIds: priv.roleIds as never, memberIds: priv.memberIds as never } } : {}),
      })
      .then(
        (room) => router.replace(`/g/${id}/r/${room.id}`),
        (e: Error) => (toast(e.message), setBusy(false)),
      )
  }
  return (
    <Sheet title={t("group.addRoom")}>
      <Field
        label={t("addRoom.name")}
        placeholder={t("addRoom.placeholder")}
        maxLength={40}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        value={name}
        onChangeText={(v) => setName(roomNameInput(v))}
        onSubmitEditing={submit}
      />
      {sections.length > 0 ? (
        <Chips
          label={t("addRoom.section")}
          value={sectionId}
          options={[["", t("addRoom.noSection")], ...sections.map((x) => [x.id as string, x.name] as const)]}
          onChange={setSectionId}
        />
      ) : null}
      {view ? <PrivatePicker view={view} value={priv} onChange={setPriv} /> : null}
      <Button label={t("group.addRoom")} disabled={name === "" || busy} onPress={submit} />
    </Sheet>
  )
}
