// Group settings › Rooms: every Room under its Section. Each opens its own page; arrows change the order.
import { can, type GroupView, orderedRooms, roomStep } from "@nawah/client"
import { useState } from "react"
import { groupSettingsHref } from "../../../app/nav.ts"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { Button, Icon, IconButton, Row, RowGroup } from "../../../ui/index.ts"
import { useRoomActions } from "../roomActions.ts"
import { RoomTile } from "../RoomIcon.tsx"
import { SectionSheet } from "../SectionSheet.tsx"
import { useSight } from "../sight.tsx"
import { Moves } from "./Moves.tsx"
import { Lead, LookOnly, Page } from "./Page.tsx"

export const RoomsPage = ({ view }: { view: GroupView }) => {
  const act = useRoomActions(view.group.id)
  const sight = useSight(view)
  const [ordering, setOrdering] = useState(false)
  const [section, setSection] = useState<string | null>(null)
  const [moved, setMoved] = useState<{ id: string; by: -1 | 1 } | null>(null)
  const manage = can(view.myPermissions, "ManageRooms")
  const opens = manage || can(view.myPermissions, "ManageRoles")
  const rooms = orderedRooms(view)
  const placed = rooms.map((r) => ({ id: r.room.id as string, sectionId: r.room.sectionId, position: r.room.position }))
  const sections = [...view.sections].sort((a, b) => a.position - b.position)
  const order = sections.map((s) => s.id as string)
  const step = (id: string, by: -1 | 1) => {
    const to = roomStep(placed, order, id, by)
    return (
      to &&
      (() => {
        // With the press, not after the question: the row must know before it is drawn in its new place.
        setMoved({ id, by })
        const run = () => void act.moveRoom(id, to.sectionId, to.position)
        const room = rooms.find((r) => r.room.id === id)!.room
        if (to.sectionId === room.sectionId) return run()
        sight.ask(
          { _tag: "Move", room, sectionId: to.sectionId },
          { title: t("gs.sight.moveTitle"), action: t("gs.sight.move"), run },
        )
      })
    )
  }
  const blocks = [{ id: null, name: t("gs.noSection") }, ...sections].map((s) => ({
    ...s,
    rooms: rooms.filter((r) => r.room.sectionId === s.id),
  }))
  return (
    <Page
      title={t("gs.rooms")}
      end={
        manage ? (
          <Button
            variant="main"
            className="text-choice max-[359px]:px-3"
            onClick={() => openSheet({ _tag: "AddRoom", groupId: view.group.id })}
          >
            <Icon name="plus" size={18} />
            {t("gs.add")}
          </Button>
        ) : null
      }
    >
      {opens ? null : <LookOnly view={view} />}
      {ordering ? <Lead>{t("gs.orderLead")}</Lead> : null}
      {blocks.map((s) =>
        s.id === null && s.rooms.length === 0 && !ordering ? null : (
          <section key={s.id ?? "none"} aria-label={s.name}>
            {s.id === null && sections.length === 0 ? null : (
              <div className="flex min-h-hit items-center">
                <h2 dir="auto" className="m-0 min-w-0 flex-1 px-3 text-meta font-semibold wrap-anywhere text-muted">
                  {s.name}
                </h2>
                {s.id !== null && opens && !ordering ? (
                  <IconButton
                    label={t("gs.sectionOptions", { name: s.name })}
                    icon="more"
                    onClick={() => setSection(s.id)}
                  />
                ) : null}
              </div>
            )}
            <RowGroup>
              {s.rooms.length === 0 ? (
                <p className="m-0 p-4 text-sub text-muted">{t("gs.noRooms")}</p>
              ) : (
                s.rooms.map(({ room }) => (
                  <Row
                    key={room.id}
                    lead={<RoomTile icon={room.icon} kind={room.kind} />}
                    label={<bdi>{room.name}</bdi>}
                    {...(ordering
                      ? {
                          end: (
                            <Moves
                              name={room.name}
                              up={step(room.id, -1)}
                              down={step(room.id, 1)}
                              take={moved?.id === room.id ? moved.by : null}
                            />
                          ),
                        }
                      : {
                          ...(room.kind === "chat" ? {} : { sub: t(`gs.kind.${room.kind}`) }),
                          ...(opens ? { href: groupSettingsHref(view.group.id, "rooms", room.id) } : {}),
                        })}
                  />
                ))
              )}
            </RowGroup>
          </section>
        ),
      )}
      {manage ? (
        <div className="flex flex-col gap-2 pt-1">
          {rooms.length > 1 || ordering ? (
            <Button
              wide
              onClick={() => {
                setMoved(null)
                setOrdering(!ordering)
              }}
            >
              {t(ordering ? "gs.done" : "gs.changeOrder")}
            </Button>
          ) : null}
          {ordering ? null : (
            <Button wide onClick={() => setSection("new")}>
              {t("gs.addSection")}
            </Button>
          )}
        </div>
      ) : null}
      <SectionSheet view={view} asked={section} onClose={() => setSection(null)} />
      {sight.dialog}
    </Page>
  )
}
