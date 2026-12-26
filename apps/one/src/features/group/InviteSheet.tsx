// Inviting people to a Group, and adding a Bot to it. Adding people by name joins the top of it with the server's
// `groups.addPeople`.
import { botDot, can, type GroupView, mayJoin } from "@nawah/client"
import { useState } from "react"
import { openNewBot, openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Row, RowGroup, Section, Sheet, useToast } from "../../ui/index.ts"
import { BotAvatar } from "../shell/avatars.tsx"
import { reloadGroup } from "./data.ts"
import { InviteCard } from "./InviteCard.tsx"

export const InviteSheet = ({
  view,
  open,
  bots,
  onClose,
}: {
  view: GroupView
  open: boolean
  /** Straight to the Bots. */
  bots: boolean
  onClose: () => void
}) => {
  const invites = can(view.myPermissions, "CreateInvites")
  const adds = can(view.myPermissions, "AddBots")
  const [page, setPage] = useState<"link" | "bots">(bots || !invites ? "bots" : "link")
  const step = page === "bots" && !bots && invites
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t(page === "link" ? "gs.invite" : "gs.addBot")}
      title={t(page === "link" ? "gs.invite" : "gs.addBot")}
      {...(step ? { onBack: () => setPage("link") } : {})}
      className="md:max-w-105"
    >
      <div className="flex flex-col gap-2 px-3 pb-4">
        {page === "link" ? (
          <>
            <InviteCard groupId={view.group.id} plain />
            {adds ? (
              <RowGroup className="bg-field">
                <Row icon="bot" label={t("gs.addBot")} onClick={() => setPage("bots")} />
              </RowGroup>
            ) : null}
          </>
        ) : (
          <Bots view={view} close={onClose} />
        )}
      </div>
    </Sheet>
  )
}

const Bots = ({ view, close }: { view: GroupView; close: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const add = (botId: string, name: string) => {
    close()
    session.call("groups.addBot", { groupId, botId: botId as never }).then(
      () => {
        toast(t("addBot.joined", { name }))
        return reloadGroup(session, groupId)
      },
      (e: Error) => toast(e.message),
    )
  }
  return (
    <Section hint={t("gs.addBotLead")}>
      <RowGroup className="bg-field">
        {store.bots.length === 0 ? <p className="m-0 p-3 text-sub text-muted">{t("addBot.none")}</p> : null}
        {store.bots.map((b) => {
          const here = view.members.some((m) => (m.memberId as string) === b.bot.id)
          const may = mayJoin(b.bot, groupId)
          return (
            <Row
              key={b.bot.id}
              lead={<BotAvatar bot={b.bot} size={40} dot={botDot(store, b)} />}
              label={<bdi>{b.bot.displayName}</bdi>}
              {...(here || may ? {} : { sub: t(b.bot.kind === "me" ? "addBot.onlyMe" : "addBot.oneGroup") })}
              value={here ? t("gs.inGroup") : ""}
              {...(here
                ? {}
                : {
                    end: may ? (
                      <Button
                        variant="main"
                        aria-label={`${t("gs.add")}: ${b.bot.displayName}`}
                        onClick={() => add(b.bot.id, b.bot.displayName)}
                      >
                        {t("gs.add")}
                      </Button>
                    ) : (
                      <Button
                        aria-label={`${b.bot.displayName}: ${t("bot.kind")}`}
                        onClick={() => openSheet({ _tag: "BotSettings", botId: b.bot.id, tab: "general" })}
                      >
                        {t("gs.change")}
                      </Button>
                    ),
                  })}
            />
          )
        })}
        {store.myServer.canCreateBots ? (
          <Row icon="plus" tone="accent" label={t("gs.newBot")} onClick={() => openNewBot(groupId)} />
        ) : null}
      </RowGroup>
    </Section>
  )
}
