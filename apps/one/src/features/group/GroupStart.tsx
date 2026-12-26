// The first thing in a Group nobody has written in yet: inviting people, or saying hello to those who are here.
import { can, groupOfConversation, type Store } from "@nawah/client"
import { isBotMember } from "@nawah/contracts"
import { useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, useToast } from "../../ui/index.ts"
import { GroupAvatar } from "../shell/avatars.tsx"
import { skippedIn } from "./newGroups.ts"

/** The Group whose first message this conversation still waits for; null for any other conversation. */
export const newGroupOf = (store: Store, conversationId: string) => {
  const at = groupOfConversation(store, conversationId)
  if (!at || at.view.rooms.length !== 1) return null
  const written = (store.messages[conversationId] ?? []).some((m) => m.kind !== "system")
  return written ? null : at.view
}

export const GroupStart = ({ conversationId }: { conversationId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const view = newGroupOf(store, conversationId)
  if (!view) return null
  const alone = view.members.filter((m) => !isBotMember(m.memberId)).length <= 1
  const skipped = skippedIn(view.group.id)
  const invites = can(view.myPermissions, "CreateInvites")
  const hello = () => {
    setBusy(true)
    session
      .call("messages.send", {
        conversationId: conversationId as never,
        body: t("gs.helloText"),
        clientId: `hello-${view.group.id}`,
        threadRootId: null,
        alsoSentToRoom: false,
      })
      .catch((e: Error) => {
        setBusy(false)
        toast(e.message)
      })
  }
  const greets = !alone && can(view.rooms[0]!.myPermissions, "SendMessages")
  return (
    <div className="glass mx-auto my-6 flex w-full max-w-90 flex-col items-center gap-3 rounded-card p-5 text-center">
      <GroupAvatar group={view.group} size={64} />
      <h2 className="m-0 text-title leading-tight font-bold text-ink">{t(alone ? "gs.justYou" : "gs.sayHello")}</h2>
      <p className="m-0 text-sub text-ink-2">
        {skipped > 0 ? t("gs.skipped", { count: skipped }) : t(alone ? "gs.justYouAdd" : "gs.sayHelloText")}
      </p>
      {greets && skipped === 0 ? (
        <Button variant="main" wide busy={busy} onClick={hello}>
          {t("gs.hello")}
        </Button>
      ) : null}
      {invites && alone && skipped === 0 ? (
        <Button variant="main" wide onClick={() => openSheet({ _tag: "AddMembers", groupId: view.group.id })}>
          <Icon name="userPlus" size={18} />
          {t("gs.addPeople")}
        </Button>
      ) : null}
      {invites ? (
        <Button
          variant={skipped > 0 ? "main" : "plain"}
          wide
          onClick={() => openSheet({ _tag: "AddMembers", groupId: view.group.id, first: "link" })}
        >
          <Icon name="link" size={18} />
          {t("gs.sendInvite")}
        </Button>
      ) : null}
    </div>
  )
}
