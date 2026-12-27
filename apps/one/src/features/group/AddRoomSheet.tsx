// Adding a Room: its name, what it is for, who sees it and where it stands.
import { can, channelsOn, type GroupView, isRoomName, roomNameInput, roomSight } from "@nawah/client"
import type { RoomKind } from "@nawah/contracts"
import { useState } from "react"
import { navigate, roomHref } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Choice, Field, Row, RowGroup, Section, Segmented, Sheet, useToast } from "../../ui/index.ts"
import { useRoomActions } from "./roomActions.ts"
import { KIND_ICON } from "./RoomIcon.tsx"
import { PeoplePick } from "./settings/PeoplePick.tsx"
import { SectionPick } from "./settings/RoomPage.tsx"
import { sectionScope, useOverwrites } from "./settings/useOverwrites.ts"
import { useRoles } from "./useRoles.ts"

const KINDS: ReadonlyArray<RoomKind> = ["chat", "announcements", "forum"]

export const AddRoomSheet = ({ view, open, onClose }: { view: GroupView; open: boolean; onClose: () => void }) => {
  const { store } = useSessionState()
  const toast = useToast()
  const act = useRoomActions(view.group.id)
  const allRoles = useRoles(view.group.id)
  const roles = allRoles.filter((r) => !r.everyone)
  const [name, setName] = useState("")
  const [kind, setKind] = useState<RoomKind>("chat")
  const [some, setSome] = useState(false)
  const [who, setWho] = useState<ReadonlyArray<string>>([])
  const [sectionId, setSectionId] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [bad, setBad] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const manages = can(view.myPermissions, "ManageRoles")
  const above = useOverwrites(view, open && manages && sectionId ? sectionScope(sectionId) : null)
  const closed = allRoles.length > 0 && !roomSight(allRoles, [above.rows], () => []).all
  const ids = (k: "role" | "member") => who.flatMap((x) => (x.startsWith(`${k}:`) ? [x.slice(k.length + 1)] : []))
  const add = () => {
    if (busy) return
    if (!isRoomName(name)) return setBad(t("gs.roomBad"))
    setBusy(true)
    act
      .addRoom({ name, kind, sectionId, only: some ? { roleIds: ids("role"), memberIds: ids("member") } : null })
      .then(
        (room) => {
          onClose()
          toast(t("gs.roomAdded"))
          void navigate(roomHref(room.groupId, room.id))
        },
        (e: Error) => setBad(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <>
      <Sheet
        open={open}
        onCancel={onClose}
        label={t("gs.addRoom")}
        title={t("gs.addRoom")}
        className="md:max-w-115"
        foot={
          <Button variant="main" wide busy={busy} onClick={add}>
            {t("gs.addRoomDo")}
          </Button>
        }
      >
        <form
          className="flex flex-col gap-1 px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <Field
            label={t("gs.name")}
            placeholder={t("gs.roomHint")}
            maxLength={40}
            // The search under it may be a second field, and then the form doesn't send itself.
            onKeyDown={(e) => {
              if (e.key !== "Enter") return
              e.preventDefault()
              add()
            }}
            autoFocus
            value={name}
            error={bad}
            onChange={(v) => {
              setBad(null)
              setName(roomNameInput(v))
            }}
          />
          <Section title={t("gs.whatFor")} hint={t("gs.kindFixed")}>
            <Choice
              className="bg-field"
              label={t("gs.whatFor")}
              value={kind}
              options={KINDS.map((k) => ({
                value: k,
                label: t(`gs.kind.${k}`),
                sub: t(`gs.kind.${k}Sub`),
                icon: k === "chat" ? "chat" : KIND_ICON[k],
              }))}
              onPick={setKind}
            />
          </Section>
          <Section
            title={t("gs.whoSees")}
            {...(some
              ? { hint: t("gs.seeSomeText") }
              : closed
                ? { hint: t("gs.sectionClosed") }
                : sectionId && !manages
                  ? { hint: t("gs.sectionMaybe") }
                  : {})}
          >
            <Segmented
              label={t("gs.whoSees")}
              value={some ? "some" : "all"}
              options={[
                { value: "all", label: t(closed ? "gs.seeSection" : "gs.seeAll") },
                { value: "some", label: t("gs.seeSome") },
              ]}
              onPick={(v) => setSome(v === "some")}
            />
          </Section>
          {some ? (
            <PeoplePick
              view={view}
              roles={roles}
              keep={(m) => m.id !== view.me.memberId}
              picked={(k, id) => who.includes(`${k}:${id}`)}
              onToggle={(k, id, on) => setWho(on ? [...who, `${k}:${id}`] : who.filter((x) => x !== `${k}:${id}`))}
            />
          ) : null}
          <Section>
            <RowGroup className="bg-field">
              {view.sections.length > 0 ? (
                <Row
                  icon="bullets"
                  label={t("gs.section")}
                  value={view.sections.find((s) => s.id === sectionId)?.name ?? t("gs.noSection")}
                  onClick={() => setPicking(true)}
                />
              ) : null}
              {channelsOn(store) && can(view.myPermissions, "ManageRooms") ? (
                <Row
                  icon="megaphone"
                  label={t("gs.channelInstead")}
                  onClick={() => openSheet({ _tag: "LinkChannel", groupId: view.group.id })}
                />
              ) : null}
            </RowGroup>
          </Section>
        </form>
      </Sheet>
      <SectionPick
        view={view}
        open={open && picking}
        value={sectionId}
        onPick={setSectionId}
        onClose={() => setPicking(false)}
      />
    </>
  )
}
