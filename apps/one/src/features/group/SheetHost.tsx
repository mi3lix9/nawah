// Port of apps/web/src/features/group/sheets.ts (SheetView): frames `ui.sheet` in the app's Sheet (a native sheet on
// Android/iOS) with its header, and draws its body. Bodies owned by other features take no props and read `ui.sheet`.
import { useMobile } from "../../app/layout.ts"
import { FeedSheets, isFeedSheet } from "../../app/FeedSheets.tsx"
import { openSheet, type Sheet as SheetT, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, IconButton, Sheet } from "../../ui/index.ts"
import { asBotSettings, backInBotSettings, BotSettings } from "../bot/settings/BotSettings.tsx"
import { TaskEditor } from "../bot/settings/TaskEditor.tsx"
import { HtmlPageSheet } from "../bot/message/HtmlPageSheet.tsx"
import { backInNewBot, NewBot } from "../new/NewBot.tsx"
import { NewDialog } from "../new/NewDialog.tsx"
import { backInShare, ShareTemplate } from "../new/Share.tsx"
import { TemplateUpdateSheet } from "../bot/TemplateUpdate.tsx"
import { isSettingsSheet, SettingsSheets } from "../settings/SettingsSheets.tsx"
import type { Store } from "@nawah/client"
import { GroupSheets, isGroupSheet } from "./GroupSheets.tsx"
import { isStickerSheet, StickerSheets } from "../stickers/StickerSheets.tsx"
import { ConversationSheets, isConversationSheet } from "../conversation/sheets.tsx"
import { MySummariesSheet } from "../summaries/MySummaries.tsx"

const close = () => openSheet(null)

const titleOf = (s: SheetT, store: Store) => {
  switch (s._tag) {
    case "HtmlPage":
      return s.title
    case "BotSettings":
      return t("title.botSettings")
    case "NewBot":
      return t("newBot.title")
    case "ShareBotTemplate":
      return t("share.back")
    case "TemplateUpdate":
      return t("upd.title")
    case "MySummaries": {
      const row = store.home.find((r) => r.type === "group" && r.group.id === s.groupId)
      return row?.type === "group" ? t("sum.titleIn", { group: iso(row.group.name) }) : t("sum.title")
    }
    case "EditAutomation":
      return s.automationId === null ? t("bs.newTask") : t("bs.editTask")
    default:
      return ""
  }
}

const Body = ({ s }: { s: SheetT }) => {
  switch (s._tag) {
    case "HtmlPage":
      return <HtmlPageSheet />
    case "EditAutomation":
      return <GroupTask key={`${s.botId}-${s.automationId}`} s={s} />
    case "MySummaries":
      return <MySummariesSheet key={s.groupId} groupId={s.groupId} />
    default:
      return null
  }
}

/** A task opened from Group settings: the same editor, in a sheet of its own. */
const GroupTask = ({ s }: { s: Extract<SheetT, { _tag: "EditAutomation" }> }) => {
  const { store } = useSessionState()
  const bot = store.bots.find((b) => b.bot.id === s.botId)?.bot
  return bot && s.groupId ? <TaskEditor bot={bot} id={s.automationId} done={close} /> : null
}

/** `full`: on a phone the sheet is a screen, so Close becomes a Back arrow at the start, like a native header. */
const Header = ({ title, full }: { title: string; full: boolean }) => {
  const phone = useMobile()
  return (
    <header
      className={cn(
        "flex items-center justify-between border-b border-[var(--rule)] px-5 py-3",
        full &&
          "max-md:sticky max-md:top-0 max-md:z-10 max-md:justify-start max-md:gap-2 max-md:bg-[var(--bg)] max-md:px-2",
      )}
    >
      <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
      {full ? (
        <button
          type="button"
          aria-label={t("common.close")}
          className={cn(
            "inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)] max-md:order-first max-md:h-11 max-md:w-11",
          )}
          onClick={close}
        >
          {phone ? <Icon name="back" size={22} /> : <Icon name="close" size={20} />}
        </button>
      ) : (
        <IconButton
          label={t("common.close")}
          icon="close"
          className="max-md:-me-2 max-md:h-11 max-md:w-11"
          onClick={close}
        />
      )}
    </header>
  )
}

export const SheetHost = () => {
  const asked = useUi((u) => u.sheet)
  // Those draw their own frame.
  const s =
    isConversationSheet(asked) ||
    isGroupSheet(asked) ||
    isFeedSheet(asked) ||
    isSettingsSheet(asked) ||
    isStickerSheet(asked)
      ? null
      : asked
  const newOpen = useUi((u) => u.newOpen)
  const { store } = useSessionState()
  // Bot settings draw their own header and body, and Back (Android's too) goes through their pages before it closes.
  const bot = asBotSettings(s)
  const phone = useMobile()
  // The Bot template windows do too.
  const own =
    s?._tag === "NewBot" ? (
      <NewBot s={s} />
    ) : s?._tag === "ShareBotTemplate" ? (
      <ShareTemplate s={s} />
    ) : s?._tag === "TemplateUpdate" ? (
      <TemplateUpdateSheet botId={s.botId} />
    ) : null
  const oneGroup = bot !== null && store.bots.find((b) => b.bot.id === bot.botId)?.bot.kind === "group"
  // On a wide screen Esc and a click outside close it; Android's Back is one page there too.
  const cancel = () =>
    openSheet(
      !phone && process.env.ONE_PLATFORM !== "android"
        ? null
        : bot
          ? backInBotSettings(bot, phone, oneGroup)
          : s?._tag === "NewBot"
            ? backInNewBot(s)
            : s?._tag === "ShareBotTemplate"
              ? backInShare(s)
              : null,
    )
  const full = bot !== null || own !== null || s?._tag === "EditAutomation" || s?._tag === "HtmlPage"
  return (
    <>
      {/* Keyed by mode: a phone presents full and plain sheets differently, and changing an open Dialog's
          presentation closes it (a Bot's settings → a question). */}
      <Sheet
        key={full ? "full" : "plain"}
        label={s ? titleOf(s, store) : t("dialog")}
        open={s !== null}
        onCancel={cancel}
        full={full}
        {...(s?._tag === "MySummaries" ? { title: titleOf(s, store) } : {})}
        className={cn(
          s?._tag === "MySummaries" && "md:max-w-[440px]",
          // One size, whatever the section holds or loads.
          (bot || own || s?._tag === "EditAutomation") &&
            "flex flex-col overflow-hidden md:h-[min(680px,calc(100dvh-48px))] md:max-h-none md:w-[min(760px,calc(100vw-48px))]",
          s?._tag === "HtmlPage" &&
            "flex flex-col overflow-hidden md:h-[calc(100dvh-48px)] md:max-h-none md:w-[calc(100vw-48px)] md:max-w-none",
        )}
      >
        {bot ? (
          <BotSettings key={bot.botId} s={bot} />
        ) : own ? (
          own
        ) : s ? (
          <>
            {s._tag === "MySummaries" ? null : <Header title={titleOf(s, store)} full={full} />}
            <Body s={s} />
          </>
        ) : null}
      </Sheet>
      <ConversationSheets />
      <StickerSheets />
      <FeedSheets />
      <GroupSheets />
      <SettingsSheets sheet={asked} />
      {newOpen ? <NewDialog /> : null}
    </>
  )
}
