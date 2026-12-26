// Settings › My Bots: each Bot with the face it has everywhere, what it does now and where it runs. A tap opens its chat;
// its settings are the button beside it.
import { botDot, botStateWords } from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openNewBot, openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotTag, Button, Empty, Icon, IconButton, Row, RowGroup, useToast } from "../../ui/index.ts"
import { BotAvatar } from "../shell/avatars.tsx"
import { homeLine } from "./home.ts"
import { botPlace } from "./place.ts"

const BotRow = ({ b }: { b: BotWithStatus }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const st = store.botStatus[b.bot.id] ?? b.status
  return (
    <Row
      flat
      lead={<BotAvatar bot={b.bot} size={44} dot={botDot(store, b)} />}
      label={<bdi>{b.bot.displayName}</bdi>}
      tag={<BotTag />}
      sub={
        <>
          <span className="block">{botStateWords(st.state, st.detail)}</span>
          <span className="block">{homeLine(store, b.bot)}</span>
        </>
      }
      onClick={() =>
        void botPlace(session, b.bot).then(
          (id) => navigate(conversationHref(id)),
          (e: Error) => toast(e.message),
        )
      }
      end={
        <IconButton
          icon="gear"
          label={t("botSettingsOf", { name: b.bot.displayName })}
          onClick={() => openSheet({ _tag: "BotSettings", botId: b.bot.id })}
        />
      }
    />
  )
}

export const BotsPage = () => {
  const { store } = useSessionState()
  const mayCreate = store.myServer.canCreateBots
  return (
    <div className="flex flex-col gap-4">
      {store.bots.length === 0 ? (
        <Empty
          icon="bot"
          title={t("me.noBots")}
          text={t("newBot.whereLead")}
          action={
            mayCreate ? (
              <Button variant="main" onClick={() => openNewBot()}>
                <Icon name="plus" size={20} />
                {t("me.newBot")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <RowGroup label={t("me.bots")}>
          {store.bots.map((b) => (
            <BotRow key={b.bot.id} b={b} />
          ))}
        </RowGroup>
      )}
      {mayCreate ? (
        <RowGroup>
          {store.bots.length === 0 ? null : (
            <Row icon="plus" tone="accent" label={t("me.newBot")} onClick={() => openNewBot()} />
          )}
          <Row
            icon="file"
            label={t("gal.gallery")}
            sub={t("gal.galleryHint")}
            onClick={() => openSheet({ _tag: "NewBot", pages: [{ _tag: "gallery" }] })}
          />
        </RowGroup>
      ) : null}
    </div>
  )
}
