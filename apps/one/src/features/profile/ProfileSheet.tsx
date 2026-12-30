// A person's or a Bot's profile over what is open: from a message, a member, a chat's top bar.
import { botDot, botStateWords, canReport, companyWords, mayOpenBotChat, sameId, type Store } from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotTag, Empty, Row, RowGroup, Sheet, Tiles, useToast } from "../../ui/index.ts"
import { homePlace } from "../bot/home.ts"
import { TemplateNotice } from "../bot/TemplateNotice.tsx"
import { BotLinks } from "../consent/ConsentSheet.tsx"
import { openReport } from "../reports/open.ts"
import { BotAvatar, photoKey } from "../shell/avatars.tsx"
import { copyHandle, findPerson, Hero, PersonProfile, useRoleHere } from "./PersonProfile.tsx"

const findBot = (store: Store, id: string): BotWithStatus | null => {
  for (const view of Object.values(store.conversations)) {
    const b = view.members.bots.find((m) => sameId(m.bot.id, id))
    if (b) return b
  }
  return store.bots.find((m) => sameId(m.bot.id, id)) ?? null
}

export const ProfileSheet = ({ open, onClose, id }: { open: boolean; onClose: () => void; id: string }) => {
  const { store } = useSessionState()
  const role = useRoleHere(id)
  const person = findPerson(store, id)
  const bot = person ? null : findBot(store, id)
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("profile.title")}
      title={t("profile.title")}
      className="md:max-w-110"
    >
      {/* The cards of a profile are white; the sheet under them is too. */}
      <div className="flex flex-col px-3 pb-4 [--bubble:var(--field)]">
        {person ? (
          <PersonProfile p={person} role={role} />
        ) : bot ? (
          <BotProfile b={bot} />
        ) : (
          <Empty icon="user" title={t("profile.gone")} />
        )}
      </div>
    </Sheet>
  )
}

const BotProfile = ({ b }: { b: BotWithStatus }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const { bot } = b
  const me = store.me?.person.id
  const dot = botDot(store, b)
  const key = bot.avatar ? null : photoKey(bot)
  const owner = findPerson(store, bot.ownerId)
  const message = () =>
    void session.call("bots.openChat", { botId: bot.id }).then(
      (c) => {
        openSheet(null)
        void navigate(conversationHref(c.id))
      },
      (e: Error) => toast(e.message),
    )
  return (
    <div data-profile={bot.id} className="flex flex-col gap-2 select-text">
      <Hero
        name={bot.displayName}
        tag={<BotTag />}
        sub={botStateWords(dot, (store.botStatus[bot.id] ?? b.status).detail)}
        photo={<BotAvatar bot={bot} size={108} live dot={dot} />}
        onPhoto={key ? () => openSheet({ _tag: "PhotoView", key, name: bot.displayName }) : undefined}
        photoLabel={t("prof.photo")}
      />
      {mayOpenBotChat(bot, me) ? (
        <Tiles
          tiles={[
            {
              icon: "chat",
              label: t(sameId(bot.ownerId, me) ? "prof.message" : "botProfile.openChat"),
              main: true,
              onClick: message,
            },
          ]}
        />
      ) : null}
      <RowGroup>
        <Row
          icon="copy"
          label={t("prof.handle")}
          value={iso(`@${bot.handle}`)}
          flat
          onClick={() => copyHandle(bot.handle, toast)}
        />
        {owner ? <Row icon="user" label={t("profile.owner")} value={<bdi>{owner.person.displayName}</bdi>} /> : null}
        <Row icon="laptop" label={t("bs.runsOn")} value={homePlace(store, bot)} />
        {bot.aiCompany ? (
          <Row
            icon="send"
            label={t("bot.sendsTo")}
            value={companyWords(bot.aiCompany, bot.ownerName, sameId(bot.ownerId, me))}
          />
        ) : null}
      </RowGroup>
      {bot.aiCompany ? <BotLinks bot={bot} /> : null}
      {canReport(store, bot.ownerId) ? (
        <RowGroup>
          <Row
            icon="flag"
            tone="danger"
            label={t("report.do")}
            onClick={() => openReport({ kind: "bot", id: bot.id }, { name: bot.displayName })}
          />
        </RowGroup>
      ) : null}
      <TemplateNotice bot={store.bots.find((x) => sameId(x.bot.id, bot.id))?.bot ?? bot} />
    </div>
  )
}
