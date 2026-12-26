// Nobody to talk to yet: who I am here, and the ways to someone. With one pane it is the chat list; beside a list it is
// the page. Under the first few chats of a new person the same ways stay as rows.
import { shownName } from "@nawah/client"
import { useState } from "react"
import { openNewBot, setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, KeepLive, Row, RowGroup, Sheet } from "../../ui/index.ts"
import { InviteSomeone } from "../join/InviteSomeone.tsx"
import { PasteInvite } from "../join/PasteInvite.tsx"
import { Steps } from "./Steps.tsx"

const findPeople = () => setUi({ newOpen: true, newKind: "chat" })

/** `more`: under other chats, where inviting someone is one of the ways and not the main button. */
const Ways = ({ more }: { more: boolean }) => {
  const { store } = useSessionState()
  const [sheet, setSheet] = useState<"bot" | "link" | "invite" | null>(null)
  const close = () => setSheet(null)
  const { canCreateGroups, canCreateBots } = store.myServer
  return (
    <>
      <RowGroup>
        {more ? <Row icon="userPlus" label={t("first.someone")} onClick={() => setSheet("invite")} /> : null}
        <Row icon="search" label={t("first.find")} sub={t("first.findSub")} onClick={findPeople} />
        {canCreateGroups ? (
          <Row
            icon="users"
            label={t("first.group")}
            sub={t("first.groupSub")}
            onClick={() => setUi({ newOpen: true, newKind: "group" })}
          />
        ) : null}
        {canCreateBots ? (
          <Row icon="bot" label={t("first.bot")} sub={t("first.botSub")} onClick={() => setSheet("bot")} />
        ) : null}
        <Row icon="link" label={t("first.link")} sub={t("first.linkSub")} onClick={() => setSheet("link")} />
      </RowGroup>
      {sheet === "invite" ? <InviteSomeone onClose={close} /> : null}
      {sheet === "link" ? <PasteInvite onClose={close} /> : null}
      {sheet === "bot" ? (
        <Sheet
          label={t("first.bot")}
          title={t("first.bot")}
          open
          onCancel={close}
          foot={
            <Button
              variant="main"
              wide
              onClick={() => {
                close()
                openNewBot()
              }}
            >
              {t("first.botGo")}
            </Button>
          }
        >
          <div className="flex flex-col gap-4 px-4 pb-2">
            <p className="m-0 text-body text-ink-2">{t("first.botAbout")}</p>
            <Steps steps={[t("first.bot1"), t("first.bot2"), t("first.bot3")]} />
          </div>
        </Sheet>
      ) : null}
    </>
  )
}

export const FirstChats = ({ card = false }: { card?: boolean }) => {
  const me = useSessionState().store.me?.person
  const [inviting, setInviting] = useState(false)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
      <KeepLive />
      <section
        aria-label={t("first.who")}
        className={cn(
          "m-auto flex w-full max-w-115 shrink-0 flex-col gap-4 px-1 py-4",
          card && "glass rounded-sheet p-6",
        )}
      >
        <header className="text-center">
          <h2 className="m-0 text-page leading-tight font-bold wrap-anywhere">
            {me ? t("first.welcome", { name: iso(shownName(me).split(/\s+/)[0]!) }) : t("first.who")}
          </h2>
          {me ? <p className="m-0 pt-1 text-body text-ink-2">{t("first.who")}</p> : null}
        </header>
        <Button variant="main" wide onClick={() => setInviting(true)}>
          <Icon name="userPlus" size={20} />
          {t("first.someone")}
        </Button>
        <Ways more={false} />
        {inviting ? <InviteSomeone onClose={() => setInviting(false)} /> : null}
      </section>
    </div>
  )
}

/** After this many chats a new person knows their way. */
const FEW = 3

/** Under the first chats of someone who signed up on this device. */
export const MoreChats = () => {
  const { store } = useSessionState()
  const firstRun = useUi((u) => u.firstRun)
  if (firstRun === null || firstRun !== store.me?.person.id || store.home.length > FEW) return null
  return (
    <section className="flex flex-col gap-2 px-3 py-4">
      <h2 className="m-0 px-3 text-meta font-semibold text-muted">{t("first.more")}</h2>
      <Ways more />
    </section>
  )
}
