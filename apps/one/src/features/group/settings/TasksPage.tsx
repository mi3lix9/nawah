// Group settings › Automatic tasks: every task of the Group's Bots, by Bot. Only a Bot's owner changes its own.
import { type GroupView, sameId, taskLine, type TaskNames } from "@nawah/client"
import { openGroupSettings } from "../../../app/nav.ts"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, Empty, Icon, Row, RowGroup, Section } from "../../../ui/index.ts"
import { loadGroupAutomations, useLoad } from "../../agents/data.ts"
import { botById } from "../../bot/access.tsx"
import { Lead, Page, Waiting } from "./Page.tsx"
import { useMembersById } from "./PeoplePick.tsx"

/** What a task's line calls the Group's Rooms and Connections. */
export const useTaskNames = (view: GroupView): TaskNames => {
  const { store } = useSessionState()
  const groupId = view.group.id as string
  const roomOf = (find: (r: GroupView["rooms"][number]["room"]) => boolean) => {
    const room = view.rooms.find((r) => find(r.room))?.room
    return room ? iso(`#${room.name}`) : null
  }
  return {
    place: (id, roomId) =>
      roomId === null ? (id === groupId ? iso(view.group.name) : null) : roomOf((r) => r.id === roomId),
    room: (id) => roomOf((r) => r.conversationId === id),
    connection: (id) => store.connections[groupId]?.find((c) => c.id === id)?.name ?? null,
  }
}

export const TasksPage = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const groupId = view.group.id as string
  const { error, retry } = useLoad(groupId, loadGroupAutomations)
  const names = useTaskNames(view)
  const list = store.groupAutomations[groupId]
  const { rows: owners } = useMembersById(
    view,
    (list ?? []).flatMap((a) => botById(store, a.botId)?.ownerId ?? []),
  )
  const more = (
    <Button wide onClick={() => openGroupSettings(groupId, "templates")}>
      <Icon name="file" size={18} />
      {t("gs.fromTemplate")}
    </Button>
  )
  return (
    <Page title={t("gs.tasks")}>
      {list === undefined ? (
        <Waiting failed={error !== null} title={t("gs.tasksFailed")} retry={retry} />
      ) : list.length === 0 ? (
        <Empty icon="clock" title={t("gs.noTasks")} text={t("gs.noTasksText")} action={more} />
      ) : (
        <>
          <Lead>{t("gs.tasksLead")}</Lead>
          {[...new Set(list.map((a) => a.botId as string))].map((botId) => {
            const bot = botById(store, botId)
            const mine = sameId(bot?.ownerId, store.me?.person.id)
            const owner = owners.find((m) => m.id === bot?.ownerId)?.name
            return (
              <Section key={botId} title={bot?.displayName ?? t("gs.bot")}>
                <RowGroup>
                  {list
                    .filter((a) => a.botId === botId)
                    .map((a) => (
                      <Row
                        key={a.id}
                        icon="clock"
                        label={<bdi>{a.name}</bdi>}
                        sub={[taskLine(a, names), a.enabled ? null : t("gs.paused")].filter(Boolean).join(" · ")}
                        value={!mine && owner ? t("gs.ownersTask", { name: iso(owner) }) : ""}
                        {...(mine
                          ? {
                              onClick: () => openSheet({ _tag: "EditAutomation", botId, automationId: a.id, groupId }),
                            }
                          : {})}
                      />
                    ))}
                </RowGroup>
              </Section>
            )
          })}
          {more}
        </>
      )}
    </Page>
  )
}
