// Removing and banning someone: asked once, wherever it starts (a Member's sheet, the panel beside a Room).
import { can, canActOn, type GroupView, isHomeGroup } from "@nawah/client"
import { isBotMember } from "@nawah/contracts"
import { useState } from "react"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Confirm, Field, Sheet, useToast } from "../../ui/index.ts"
import { reloadGroup } from "./data.ts"

export interface Asked {
  readonly what: "remove" | "ban"
  readonly id: string
  readonly name: string
}

/** Names of who was banned from here: a banned member is in no list the app has. */
export const bannedNames = new Map<string, string>()

/** A Bot goes only for someone who may do both. */
export const mayRemoveBots = (view: GroupView) =>
  can(view.myPermissions, "RemoveMembers") && can(view.myPermissions, "ManageBots")
export const botNeeds = () =>
  t("gs.botNeeds", { remove: t("perm.flag.RemoveMembers"), manage: t("perm.flag.ManageBots") })

export const useCanAct = (groupId: string) => {
  const { store } = useSessionState()
  return {
    remove: (id: string) =>
      canActOn(store, groupId, id, "RemoveMembers") &&
      (!isBotMember(id as never) || can(store.groups[groupId]?.myPermissions ?? [], "ManageBots")),
    ban: (id: string) => !isBotMember(id as never) && canActOn(store, groupId, id, "BanMembers"),
  }
}

export const AskMember = ({
  groupId,
  asked,
  onClose,
  onDone,
}: {
  groupId: string
  asked: Asked | null
  onClose: () => void
  /** They are out. */
  onDone?: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [reason, setReason] = useState("")
  // What it says stays while it closes.
  const [last, setLast] = useState(asked)
  if (asked !== null && asked !== last) {
    setLast(asked)
    setReason("")
  }
  const name = iso(last?.name ?? "")
  const bot = last !== null && isBotMember(last.id as never)
  const company = isHomeGroup(store, groupId) && !bot
  const run = (call: Promise<unknown>, done: string) =>
    void call.then(
      () => {
        toast(done)
        onDone?.()
        return reloadGroup(session, groupId)
      },
      (e: Error) => toast(e.message),
    )
  const ban = () => {
    if (last === null) return
    bannedNames.set(last.id, last.name)
    onClose()
    run(
      session.call("groups.ban", {
        groupId: groupId as never,
        memberId: last.id as never,
        reason: reason.trim() || null,
      }),
      t("gs.bannedToast", { name }),
    )
  }
  return (
    <>
      <Confirm
        open={asked?.what === "remove"}
        onClose={onClose}
        title={t("gs.removeTitle", { name })}
        text={t(bot ? "gs.removeBotText" : company ? "gs.removeWorkspaceText" : "gs.removeText")}
        action={t("gs.remove")}
        icon="minus"
        onConfirm={() =>
          last &&
          run(
            session.call("groups.removeMember", { groupId: groupId as never, memberId: last.id as never }),
            t("gs.removed", { name }),
          )
        }
      />
      <Sheet
        open={asked?.what === "ban"}
        onCancel={onClose}
        label={t("gs.banTitle", { name })}
        title={t("gs.banTitle", { name })}
        className="md:max-w-100"
        foot={
          <>
            <Button variant="danger" wide onClick={ban}>
              {t("gs.ban")}
            </Button>
            <Button wide onClick={onClose}>
              {t("common.cancel")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 px-4 pb-2">
          <p className="m-0 text-sub text-ink-2">{t(company ? "gs.banWorkspaceText" : "gs.banText")}</p>
          <Field
            label={t("gs.banReason")}
            hint={t("gs.banReasonHint")}
            value={reason}
            maxLength={200}
            onChange={setReason}
          />
        </div>
      </Sheet>
    </>
  )
}
