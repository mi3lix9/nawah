// A Section: a new one, or an old one's name, what people can do in its Rooms, and deleting it.
import { can, type GroupView } from "@nawah/client"
import { useState } from "react"
import { openGroupSettings } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { Button, Field, Row, RowGroup, Section, Sheet, useToast } from "../../ui/index.ts"
import { useRoomActions } from "./roomActions.ts"
import { useSight } from "./sight.tsx"

/** `asked`: "new", or a Section's id. */
export const SectionSheet = ({
  view,
  asked,
  onClose,
}: {
  view: GroupView
  asked: string | null
  onClose: () => void
}) => {
  const act = useRoomActions(view.group.id)
  const toast = useToast()
  const section = view.sections.find((s) => s.id === asked)
  const [last, setLast] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const sight = useSight(view)
  if (asked !== last) {
    setLast(asked)
    if (asked !== null) {
      setName(section?.name ?? "")
      setBad(false)
    }
  }
  const title = t(section ? "gs.section" : "gs.addSection")
  const save = async () => {
    const n = name.trim()
    if (busy) return
    if (n === "") return setBad(true)
    if (section && n === section.name) return onClose()
    setBusy(true)
    const ok = await (section ? act.renameSection(section.id, n) : act.addSection(n))
    setBusy(false)
    if (!ok) return
    toast(t(section ? "gs.saved" : "gs.sectionAdded"))
    onClose()
  }
  return (
    <>
      <Sheet
        open={asked !== null}
        onCancel={onClose}
        label={title}
        title={title}
        className="md:max-w-105"
        foot={
          can(view.myPermissions, "ManageRooms") ? (
            <Button variant="main" wide busy={busy} onClick={() => void save()}>
              {t(section ? "gs.save" : "gs.addSection")}
            </Button>
          ) : null
        }
      >
        <form
          className="flex flex-col gap-1 px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Field
            label={t("gs.name")}
            placeholder={t("gs.sectionHint")}
            maxLength={40}
            autoFocus={!section}
            disabled={!can(view.myPermissions, "ManageRooms")}
            value={name}
            hint={t("gs.sectionLead")}
            error={bad ? t("gs.sectionBad") : null}
            onChange={(v) => {
              setBad(false)
              setName(v)
            }}
          />
          {section ? (
            <Section>
              <RowGroup className="bg-field">
                {can(view.myPermissions, "ManageRoles") ? (
                  <Row
                    icon="shield"
                    label={t("gs.roomCan")}
                    onClick={() => {
                      onClose()
                      openGroupSettings(view.group.id, "sections", section.id)
                    }}
                  />
                ) : null}
                {can(view.myPermissions, "ManageRooms") ? (
                  <Row
                    icon="trash"
                    tone="danger"
                    label={t("gs.deleteSection")}
                    sub={t("gs.deleteSectionText")}
                    onClick={() => {
                      onClose()
                      sight.ask(
                        { _tag: "DeleteSection", sectionId: section.id },
                        {
                          title: t("gs.deleteSectionTitle"),
                          always: t("gs.deleteSectionText"),
                          action: t("gs.deleteSection"),
                          run: () => void act.deleteSection(section.id),
                        },
                      )
                    }}
                  />
                ) : null}
              </RowGroup>
            </Section>
          ) : null}
        </form>
      </Sheet>
      {sight.dialog}
    </>
  )
}
