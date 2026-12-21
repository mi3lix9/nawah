// Small parts the proactive-Bot screens share: section titles, choice chips, the rooms a Bot is in, empty states.
import type { Store } from "@nawah/client"
import type { Automation, AutomationOutcome } from "@nawah/contracts"
import { type ReactNode, useEffect } from "react"
import { reloadGroup } from "../group/data.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, Icon, type IconName } from "../../ui/index.ts"

export const SectionTitle = ({ title, hint, end }: { title: string; hint?: string; end?: ReactNode }) => (
  <div className="flex items-end gap-3">
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {hint ? <p className="text-xs text-[var(--muted)]">{hint}</p> : null}
    </div>
    {end}
  </div>
)

/** A row of pill choices that wraps (trigger kinds, targets). */
export const ChoiceChips = <V extends string>({
  label,
  value,
  options,
  pick,
}: {
  label: string
  value: V
  options: ReadonlyArray<{ readonly value: V; readonly label: string; readonly icon?: string }>
  pick: (v: V) => void
}) => (
  <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        role="radio"
        aria-checked={value === o.value}
        onClick={() => pick(o.value)}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors",
          value === o.value
            ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--ink)]"
            : "border-[var(--rule)] text-[var(--ink-2)] hover:bg-[var(--hover)]",
        )}
      >
        {o.icon ? <span aria-hidden="true">{o.icon}</span> : null}
        {o.label}
      </button>
    ))}
  </div>
)

export const Empty = ({ icon, text, children }: { icon: IconName; text: string; children?: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-[var(--muted)]">
    <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface-2)]">
      <Icon name={icon} size={22} />
    </span>
    {text}
    {children}
  </div>
)

/** The emoji for a trigger kind, in lists. */
export const triggerEmoji = (a: Pick<Automation, "when">) =>
  ({
    once: "🔁",
    weekly: "⏰",
    interval: "⏱️",
    "check-in": "◎",
    event: "⚡",
    webhook: "🔗",
    connection: "⇄",
  })[a.when._tag]

export const OUTCOME_CLASS: Record<AutomationOutcome, string> = {
  queued: "text-[var(--muted)]",
  running: "text-[var(--accent)]",
  posted: "text-[var(--ok,#16a34a)]",
  silent: "text-[var(--muted)]",
  skipped: "text-[var(--muted)]",
  missed: "text-[#b45309] dark:text-[#fbbf24]",
  failed: "text-[var(--danger)]",
}

export const outcomeWords = (o: AutomationOutcome) => t(`ag.outcome.${o}`)

/** Rooms a Bot is a member of, across my loaded Groups: where its automations may post. */
export const botRooms = (store: Store, botId: string) =>
  Object.values(store.groups).flatMap((view) =>
    view.members.some((m) => m.memberId === botId)
      ? view.rooms.map((r) => ({
          groupId: view.group.id as string,
          groupName: view.group.name,
          roomId: r.room.id as string,
          conversationId: r.room.conversationId as string,
          name: r.room.name,
        }))
      : [],
  )

/** Loads every Group on my home list once, so pickers can list their rooms. */
export const useMyGroups = () => {
  const session = useSession()
  const { store } = useSessionState()
  const ids = store.home.flatMap((r) => (r.type === "group" ? [r.group.id as string] : []))
  const key = ids.join(",")
  useEffect(() => {
    for (const id of ids) if (!session.getState().store.groups[id]) void reloadGroup(session, id).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key])
}

export const rowClass =
  "flex flex-col divide-y divide-[var(--rule)] rounded-xl border border-[var(--rule)] bg-[var(--bg)]"
