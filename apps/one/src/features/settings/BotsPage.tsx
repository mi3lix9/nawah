// Settings › My Bots and computers: my Bots, each opening its settings, and the computers they work on.
import { botDot, botStateWords, rowTime } from "@nawah/client"
import type { BotWithStatus, Connector } from "@nawah/contracts"
import { useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openNewBot, openSheet } from "../../app/ui.ts"
import { namesOf, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Confirm, IconButton, Row, RowGroup, Section, Sheet, StatusDot, useToast } from "../../ui/index.ts"
import { homeLine } from "../bot/home.ts"
import { botPlace } from "../bot/place.ts"
import { BotAvatar } from "../shell/avatars.tsx"
import { LinkBox, useConnectLink } from "./connect.tsx"
import { loadMePage } from "./data.ts"
import { useLoad } from "./load.ts"
import { Page, useOffline } from "./pieces.tsx"
import { markSaved } from "./save.ts"
import { isT3Desktop } from "./t3" // no extension: the platform file wins

const BotRow = ({ b }: { b: BotWithStatus }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const st = store.botStatus[b.bot.id] ?? b.status
  const name = b.bot.displayName
  return (
    <Row
      lead={<BotAvatar bot={b.bot} size={40} dot={botDot(store, b)} />}
      label={<bdi>{name}</bdi>}
      sub={`${botStateWords(st.state, st.detail)} · ${homeLine(store, b.bot)}`}
      onClick={() => openSheet({ _tag: "BotSettings", botId: b.bot.id })}
      end={
        <IconButton
          label={t("bots.chatWith", { name })}
          icon="chat"
          onClick={() =>
            void botPlace(session, b.bot).then(
              (id) => navigate(conversationHref(id)),
              (e: Error) => toast(e.message),
            )
          }
        />
      }
    />
  )
}

const ComputerRow = ({ c, disabled, onAsk }: { c: Connector; disabled: boolean; onAsk: () => void }) => (
  <Row
    icon="laptop"
    label={<bdi>{c.name}</bdi>}
    sub={
      <span className="inline-flex items-center gap-1.5">
        <StatusDot dot={c.online ? "online" : "offline"} size={8} />
        {c.online
          ? t("presence.online")
          : c.lastSeenAt
            ? t("bots.offSince", { time: rowTime(c.lastSeenAt, Date.now()) })
            : t("me.neverConnected")}
      </span>
    }
    disabled={disabled}
    onClick={onAsk}
  />
)

export const BotsPage = () => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const offline = useOffline()
  const { state, retry } = useLoad("mine", loadMePage)
  const { link, expired, ask, drop } = useConnectLink()
  const [picked, setPicked] = useState<Connector | null>(null)
  const [open, setOpen] = useState(false)
  const connect = () => void ask().catch((e: Error) => toast(e.message))
  const makes = store.myServer.canCreateBots
  const working = store.bots.filter((b) => b.bot.connectorId === picked?.id).map((b) => b.bot.displayName)
  const t3 = isT3Desktop()
  return (
    <Page title={t("set.botsTitle")} root state={state} onRetry={retry}>
      <Section title={t("set.bots")}>
        <RowGroup>
          {store.bots.length === 0 && !makes ? <Row icon="bot" label={t("me.noBots")} /> : null}
          {store.bots.map((b) => (
            <BotRow key={b.bot.id} b={b} />
          ))}
          {makes ? <Row icon="plus" tone="accent" label={t("me.newBot")} onClick={() => openNewBot()} /> : null}
          {makes ? (
            <Row
              icon="search"
              label={t("bots.ready")}
              onClick={() => openSheet({ _tag: "NewBot", pages: [{ _tag: "gallery" }] })}
            />
          ) : null}
        </RowGroup>
      </Section>
      <Section title={t("bots.computers")} hint={t("bots.computersHint")}>
        <RowGroup>
          {store.connectors.map((c) => (
            <ComputerRow
              key={c.id}
              c={c}
              disabled={offline}
              onAsk={() => {
                setPicked(c)
                setOpen(true)
              }}
            />
          ))}
          <Row
            icon="plus"
            tone="accent"
            label={t(t3 ? "connectT3" : "bots.connect")}
            {...(t3 ? { sub: t("insideT3") } : {})}
            disabled={offline}
            onClick={connect}
          />
        </RowGroup>
      </Section>
      <Sheet
        open={link !== null}
        onCancel={drop}
        label={t(t3 ? "connectT3" : "bots.connect")}
        title={t(t3 ? "connectT3" : "bots.connect")}
        className="md:max-w-120"
      >
        <div className="px-4 pb-4">
          {link ? <LinkBox link={link} expired={expired} lead={t("runThis")} onNew={connect} /> : null}
        </div>
      </Sheet>
      <Confirm
        open={open}
        onClose={() => setOpen(false)}
        title={t("bots.disconnectTitle", { name: picked?.name ?? "" })}
        text={working.length ? t("bots.stops", { names: namesOf(working) }) : t("bots.noneThere")}
        action={t("bots.disconnect")}
        onConfirm={() => {
          if (!picked) return
          void session
            .call("connectors.revoke", { connectorId: picked.id })
            .then(() => loadMePage(session))
            .then(markSaved, (e: Error) => toast(e.message))
        }}
      />
    </Page>
  )
}
