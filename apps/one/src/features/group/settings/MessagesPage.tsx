// Group settings › System messages: the Room that says who joined, or none, and who sees who removed someone.
import type { GroupView } from "@nawah/client"
import type { RemoverShown, SystemMessageSettings } from "@nawah/contracts"
import { useEffect, useMemo, useRef, useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Choice, Row, RowGroup, Section, Sheet, useToast } from "../../../ui/index.ts"
import { editsOf } from "../edits.ts"
import { KIND_ICON, RoomGlyph } from "../RoomIcon.tsx"
import { Lead, Page, Waiting } from "./Page.tsx"

const NONE = "none"

export const MessagesPage = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const toast = useToast()
  const groupId = view.group.id
  const [settings, setSettings] = useState<SystemMessageSettings | null>(null)
  const [failed, setFailed] = useState(false)
  const [asking, setAsking] = useState<"join" | "remover" | null>(null)
  const load = () => {
    setFailed(false)
    session.call("groups.systemMessages", { groupId }).then(setSettings, () => setFailed(true))
  }
  useEffect(load, [session, groupId])
  const rooms = view.rooms.map((r) => r.room)
  // Ids are in the order of time: the smallest is the Group's first Room, where the other lines go.
  const first = rooms.reduce<(typeof rooms)[number] | null>((a, r) => (a === null || r.id < a.id ? r : a), null)
  const joinRoom = rooms.find((r) => r.id === settings?.joinRoomId)
  const shown = useRef(settings)
  shown.current = settings
  const edits = useMemo(() => {
    const read = () => session.call("groups.systemMessages", { groupId })
    return editsOf<SystemMessageSettings>({
      get: () => shown.current!,
      show: setSettings,
      // Both go together: the one I didn't touch is what it is now, not what it was when the page opened.
      send: async (next, was) => {
        const now = await read()
        return session.call("groups.setSystemMessages", {
          groupId,
          joinRoomId: next.joinRoomId === was.joinRoomId ? now.joinRoomId : next.joinRoomId,
          showRemover: next.showRemover === was.showRemover ? now.showRemover : next.showRemover,
        })
      },
      read,
    })
  }, [session, groupId])
  const save = (patch: Partial<SystemMessageSettings>) => {
    setAsking(null)
    void edits.change((s) => ({ ...s, ...patch })).then((e) => e && toast(e.message))
  }
  const named = (name: string) => t("gs.inRoom", { room: iso(`#${name}`) })
  return (
    <Page title={t("gs.messages")}>
      <Lead>{t("gs.messagesLead")}</Lead>
      {settings === null ? (
        <Waiting failed={failed} title={t("gs.messagesFailed")} retry={load} />
      ) : (
        <Section {...(first ? { hint: t("gs.othersSee", { room: iso(`#${first.name}`) }) } : {})}>
          <RowGroup>
            <Row
              icon="userPlus"
              label={t("gs.whenJoins")}
              value={settings.joinRoomId === null ? t("gs.dontShow") : named(joinRoom?.name ?? first?.name ?? "")}
              onClick={() => setAsking("join")}
            />
            <Row
              icon="eye"
              label={t("gs.whoRemoved")}
              value={t(`gs.remover.${settings.showRemover}`)}
              onClick={() => setAsking("remover")}
            />
          </RowGroup>
        </Section>
      )}
      <Sheet
        open={asking === "join"}
        onCancel={() => setAsking(null)}
        label={t("gs.whenJoins")}
        title={t("gs.whenJoins")}
        className="md:max-w-90"
      >
        <div className="px-3 pb-4">
          <Choice
            className="bg-field"
            label={t("gs.whenJoins")}
            value={settings?.joinRoomId ?? NONE}
            options={[
              { value: NONE, label: t("gs.dontShow") },
              ...rooms.map((r) => ({
                value: r.id as string,
                label: r.name,
                ...(r.icon ? { lead: <RoomGlyph icon={r.icon} size={20} /> } : { icon: KIND_ICON[r.kind] }),
              })),
            ]}
            onPick={(v) => save({ joinRoomId: v === NONE ? null : (v as never) })}
          />
        </div>
      </Sheet>
      <Sheet
        open={asking === "remover"}
        onCancel={() => setAsking(null)}
        label={t("gs.whoRemoved")}
        title={t("gs.whoRemoved")}
        className="md:max-w-90"
      >
        <div className="px-3 pb-4">
          <Choice<RemoverShown>
            className="bg-field"
            label={t("gs.whoRemoved")}
            value={settings?.showRemover ?? null}
            options={(["everyone", "admins", "none"] as const).map((value) => ({
              value,
              label: t(`gs.remover.${value}`),
            }))}
            onPick={(showRemover) => save({ showRemover })}
          />
        </div>
      </Sheet>
    </Page>
  )
}
