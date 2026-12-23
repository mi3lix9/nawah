// Bot settings › General: who the Bot is for (`Bot.kind`, specs/bot-model/SPEC.md §2). Another kind, or another Group
// for a Bot of one Group, first says what it takes away and asks once.
import {
  homeGroupChoices,
  kindFields,
  type KindFields,
  loadKindChanges,
  losesPlaces,
  onlyChoice,
  setBotKind,
} from "@nawah/client"
import type { Bot, BotKind, BotKindChanges, GroupId } from "@nawah/contracts"
import { useEffect, useRef, useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Skeleton, useToast } from "../../../ui/index.ts"
import { useMyGroups } from "../../agents/parts.tsx"
import { KindCards } from "../KindCards.tsx"
import { loadBotPlaces } from "./Groups.tsx"
import { List, NoRows, PickRow } from "./parts.tsx"
import { trackSave } from "./save.ts"

const names = (list: ReadonlyArray<{ readonly name: string }>) => list.map((x) => iso(x.name)).join(t("bs.comma"))

/** What the switch takes away, a line each. */
const changeLines = (c: BotKindChanges): ReadonlyArray<string> => [
  ...(c.groups.length + c.channels.length > 0
    ? [t("bs.kind.leaves", { names: names([...c.groups, ...c.channels]) })]
    : []),
  ...(c.myBotChat ? [t("bs.kind.myChat")] : []),
  ...(c.otherBotChats > 0 ? [t("bs.kind.chats", { count: c.otherBotChats })] : []),
  ...(c.guestMode ? [t("bs.kind.guest")] : []),
  ...(c.automations.length > 0 ? [t("bs.kind.tasks", { names: names(c.automations) })] : []),
]

export const Kind = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  useMyGroups()
  const [asking, setAsking] = useState<{ kind: BotKind; groupId: GroupId | null } | null>(null)
  const [changes, setChanges] = useState<BotKindChanges | null>(null)
  const [busy, setBusy] = useState(false)
  const latest = useRef<object | null>(null)
  const askRef = useRef<HTMLDivElement | null>(null)
  const homes = homeGroupChoices(store, bot.id)

  const close = () => {
    latest.current = null
    setAsking(null)
    setChanges(null)
  }
  const apply = (fields: KindFields) => {
    setBusy(true)
    void trackSave(
      bot.id,
      session.run((call) => setBotKind(call, bot.id, fields)),
    )
      .then(
        (update) => {
          session.update(update)
          // The Groups it is in now.
          void loadBotPlaces(session, bot.id).catch(() => {})
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => {
        setBusy(false)
        close()
      })
  }
  /** Nothing to lose: it is done at once. A Group is always shown before the Bot joins it. */
  const ask = (kind: BotKind, groupId: GroupId | null) => {
    const mine = {}
    latest.current = mine
    setAsking({ kind, groupId })
    setChanges(null)
    const fields = kindFields(kind, groupId)
    if (!fields) return
    session
      .run((call) => loadKindChanges(call, bot.id, fields))
      .then(
        (c) => {
          if (latest.current !== mine) return
          if (kind !== "group" && !losesPlaces(c)) apply(fields)
          else setChanges(c)
        },
        (e: Error) => {
          if (latest.current !== mine) return
          toast(e.message)
          close()
        },
      )
  }
  const pick = (kind: BotKind) => {
    if (kind === bot.kind) close()
    else ask(kind, kind === "group" ? (onlyChoice(homes)?.group.id ?? null) : null)
  }
  const shown = asking !== null && (asking.kind === "group" || changes !== null)
  useEffect(() => {
    if (shown) askRef.current?.scrollIntoView?.({ block: "nearest" })
  }, [shown])

  const groupId = asking ? asking.groupId : bot.homeGroupId
  const fields = asking ? kindFields(asking.kind, asking.groupId) : null
  const lines = changes ? changeLines(changes) : []
  return (
    <>
      <KindCards value={asking?.kind ?? bot.kind} change={pick} disabled={busy} />
      {(asking?.kind ?? bot.kind) === "group" ? (
        <div className="mt-2.5">
          {homes.length === 0 && asking ? (
            <NoRows load={null} empty={t("bs.kind.noGroups")} />
          ) : (
            <List>
              <li>
                <PickRow
                  title={t("bs.kind.group")}
                  value={groupId ?? ""}
                  {...(groupId === null ? { shown: t("bs.kind.pickGroup") } : {})}
                  options={homes.map((g) => ({ value: g.group.id, label: g.group.name }))}
                  pick={(id) => (id === bot.homeGroupId ? close() : ask("group", id as GroupId))}
                />
              </li>
            </List>
          )}
        </div>
      ) : null}
      {asking && shown ? (
        <div
          ref={askRef}
          role="group"
          aria-label={t("bs.kind.ask", { kind: t(`bot.kind.${asking.kind}`) })}
          className="mt-2.5 flex flex-col gap-2 rounded-xl bg-[var(--warn-soft)] px-3.5 py-3 text-[13px]"
        >
          <p className="font-semibold">{t("bs.kind.ask", { kind: t(`bot.kind.${asking.kind}`) })}</p>
          {fields === null ? null : changes === null ? (
            <div role="status" aria-label={t("common.loading")}>
              <Skeleton className="h-5 w-3/4 rounded-md" />
            </div>
          ) : (
            <ul role="status" className="flex list-disc flex-col gap-0.5 ps-4">
              {(lines.length > 0 ? lines : [t("bs.kind.nothing")]).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              variant="primary"
              disabled={busy || fields === null || changes === null}
              onClick={() => fields && apply(fields)}
            >
              {t("bs.change")}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={close}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : asking === null && bot.kind !== "everywhere" ? (
        <p className="mt-2 px-1 text-[12.5px] text-[var(--muted)]">{t(`bs.kind.${bot.kind}Lacks`)}</p>
      ) : null}
    </>
  )
}
