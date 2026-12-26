// Group settings → Automations: every automation of the Group's Bots, by Bot, for its admins. Editing opens the
// same builder; only the Bot's owner may save it (the server says so otherwise).
import { type GroupView, taskLine, type TaskNames } from "@nawah/client"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Icon } from "../../ui/index.ts"
import { botById } from "../bot/access.tsx"
import { loadGroupAutomations, useLoad } from "./data.ts"
import { Heading, LinkRow, List, NoRows, rowClass, Words } from "../bot/settings/parts.tsx"
import { taskIcon } from "./parts.tsx"

export const GroupAutomationsTab = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const groupId = view.group.id as string
  const roomOf = (find: (r: GroupView["rooms"][number]["room"]) => boolean) => {
    const room = view.rooms.find((r) => find(r.room))?.room
    return room ? iso(`#${room.name}`) : null
  }
  const names: TaskNames = {
    place: (id, roomId) =>
      roomId === null ? (id === groupId ? iso(view.group.name) : null) : roomOf((r) => r.id === roomId),
    room: (id) => roomOf((r) => r.conversationId === id),
    connection: (id) => store.connections[groupId]?.find((c) => c.id === id)?.name ?? null,
  }
  const load = useLoad(groupId, loadGroupAutomations)
  const list = store.groupAutomations[groupId]
  const me = store.me?.person.id
  const bots = [...new Set((list ?? []).map((a) => a.botId as string))]
  return (
    <section aria-label={t("ag.automations")}>
      <Heading hint={t("ag.groupAutomationsHint")}>{t("ag.automations")}</Heading>
      {list === undefined || list.length === 0 ? (
        <NoRows load={list === undefined ? load : null} empty={t("ag.groupEmpty")} />
      ) : (
        bots.map((botId) => {
          const bot = botById(store, botId)
          const mine = bot?.ownerId === me
          const name = bot?.displayName ?? botId
          return (
            <div key={botId} className="mb-3 flex flex-col gap-1">
              <h5 dir="auto" className="m-0 px-1 text-meta font-semibold text-muted">
                {name}
              </h5>
              <List label={name}>
                {list
                  .filter((a) => a.botId === botId)
                  .map((a) => {
                    const line = `${taskLine(a, names)}${a.enabled ? "" : ` · ${t("ag.off")}`}`
                    return (
                      <li key={a.id}>
                        {mine ? (
                          <LinkRow
                            auto
                            icon={taskIcon(a)}
                            title={a.name}
                            sub={line}
                            onClick={() => openSheet({ _tag: "EditAutomation", botId, automationId: a.id, groupId })}
                          />
                        ) : (
                          <div className={rowClass}>
                            <Icon name={taskIcon(a)} size={22} className="text-ink-2" />
                            <Words auto title={a.name} sub={line} />
                          </div>
                        )}
                      </li>
                    )
                  })}
              </List>
            </div>
          )
        })
      )}
    </section>
  )
}
