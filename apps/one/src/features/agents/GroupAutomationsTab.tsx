// Group settings → Automations: every automation of the Group's Bots, by Bot, for its admins. Editing opens the
// same builder; only the Bot's owner may save it (the server says so otherwise).
import { type GroupView, taskLine, type TaskNames } from "@nawah/client"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon } from "../../ui/index.ts"
import { botById } from "../bot/access.tsx"
import { loadGroupAutomations, useLoad } from "./data.ts"
import { Empty, rowClass, SectionTitle, triggerEmoji } from "./parts.tsx"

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
  useLoad(groupId, loadGroupAutomations)
  const list = store.groupAutomations[groupId]
  const me = store.me?.person.id
  const bots = [...new Set((list ?? []).map((a) => a.botId as string))]
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs">
      <SectionTitle title={t("ag.automations")} hint={t("ag.groupAutomationsHint")} />
      {list === undefined ? (
        <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p>
      ) : list.length === 0 ? (
        <Empty icon="clock" text={t("ag.groupEmpty")} />
      ) : (
        bots.map((botId) => {
          const bot = botById(store, botId)
          const mine = bot?.ownerId === me
          return (
            <div key={botId} className="flex flex-col gap-1.5">
              <h4 className="px-1 text-xs font-medium text-[var(--muted)]">{bot?.displayName ?? botId}</h4>
              <ul className={rowClass}>
                {list
                  .filter((a) => a.botId === botId)
                  .map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        disabled={!mine}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-start enabled:hover:bg-[var(--hover)]"
                        onClick={() => openSheet({ _tag: "EditAutomation", botId, automationId: a.id, groupId })}
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)]"
                        >
                          {triggerEmoji(a)}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span
                            dir="auto"
                            className={cn("truncate text-sm font-medium", !a.enabled && "text-[var(--muted)]")}
                          >
                            {a.name}
                            {!a.enabled ? <span className="font-normal">{` · ${t("ag.off")}`}</span> : null}
                          </span>
                          <span className="truncate text-xs text-[var(--muted)]">{taskLine(a, names)}</span>
                        </span>
                        {mine ? (
                          <Icon name="chevronRight" size={16} className="text-[var(--muted)] rtl:-scale-x-100" />
                        ) : null}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )
        })
      )}
    </section>
  )
}
