// Port of apps/web/src/features/group/sheets.ts (SheetView): frames `ui.sheet` in the app's Sheet (a native sheet on
// Android/iOS) with its header, and draws its body. Bodies owned by other features take no props and read `ui.sheet`.
import { useMobile } from "../../app/layout.ts"
import { openSheet, type Sheet as SheetT, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, IconButton, Sheet } from "../../ui/index.ts"
import { asBotSettings, backInBotSettings, BotSettings } from "../bot/settings/BotSettings.tsx"
import { TaskEditor } from "../bot/settings/TaskEditor.tsx"
import { HtmlPageSheet } from "../bot/message/HtmlPageSheet.tsx"
import { DeleteMessagesSheet, ForwardSheet } from "../conversation/select/ForwardSheet.tsx"
import { backInNewBot, NewBot } from "../new/NewBot.tsx"
import { NewDialog } from "../new/NewDialog.tsx"
import { backInShare, ShareTemplate } from "../new/Share.tsx"
import { TemplateUpdateSheet } from "../bot/TemplateUpdate.tsx"
import { ProfileSheet } from "../profile/ProfileSheet.tsx"
import { ChangePasswordSheet } from "../settings/ChangePasswordSheet.tsx"
import { StatusSheet } from "../status/StatusSheet.tsx"
import { DeleteThreadSheet } from "../thread/DeleteThreadSheet.tsx"
import { packOf, stickerLibrary, type Store } from "@nawah/client"
import {
  ConfirmBlockSheet,
  ConfirmRemoveContactSheet,
  EditContactSheet,
  editContactTitle,
  PeoplePickerSheet,
  pickerTitle,
} from "../privacy/PrivacySheets.tsx"
import { EditFolderSheet, editFolderTitle } from "../folders/EditFolderSheet.tsx"
import { AddStatusRulesSheet, NewStatusRulesSheet } from "../statusRules/TemplateSheets.tsx"
import { EditStatusRuleSheet, StatusRuleGroupSheet } from "../statusRules/RuleSheets.tsx"
import { EditPlaceSheet } from "../statusRules/PlaceSheets.tsx"
import { ChannelSheetBody, channelSheetTitle } from "../channels/sheets.tsx"
import { GroupSheets, isGroupSheet } from "./GroupSheets.tsx"
import { ConfirmRevoke, PhotoView } from "./sheets.tsx"
import { StickerPackSheet } from "../stickers/PackSheet.tsx"
import { EditStickerPackSheet, SavedStickersSheet } from "../stickers/PackPage.tsx"
import { StickerEditorSheet } from "../stickers/StickerEditor.tsx"
import { NewStickerPackSheet } from "../stickers/StickersPage.tsx"
import { PinMessageConfirm, UnpinAllConfirm } from "../conversation/pins/Pins.tsx"
import { MySummariesSheet } from "../summaries/MySummaries.tsx"

const close = () => openSheet(null)

const titleOf = (s: SheetT, store: Store) => {
  switch (s._tag) {
    case "EditContact":
      return editContactTitle(s.personId, store)
    case "ConfirmRemoveContact":
      return t("contacts.removeName", { name: s.name })
    case "ConfirmBlock":
      return t(s.block ? "blocked.blockName" : "blocked.unblockName", { name: s.name })
    case "PickPeople":
      return pickerTitle(s)
    case "EditFolder":
      return editFolderTitle(s)
    case "StickerPack":
      return t("stickers.pack")
    case "StickerEditor":
      return t(s.sticker ? "stickers.editTitle" : "stickers.newTitle")
    case "EditStickerPack":
      return packOf(stickerLibrary(store), s.packId)?.name ?? t("stickers.pack")
    case "NewStickerPack":
      return t("stickers.newPack")
    case "SavedStickers":
      return t("stickers.savedTitle")
    case "Status":
      return t("setStatus")
    case "AddStatusRules":
    case "NewStatusRules":
      return t("rules.newSet")
    case "StatusRuleGroup":
      return store.statusRules.groups.find((g) => g.id === s.groupId)?.name ?? t("rules.title")
    case "EditStatusRule":
      return s.ruleId === null ? t("rules.newRule") : t("rules.editRule")
    case "EditPlace":
      return s.placeId === null ? t("rules.newPlace") : t("rules.editPlace")
    case "ConfirmRevoke":
      return t("me.revokeTitle", { name: s.name })
    case "DeleteThread":
      return t("threads.delete")
    case "ChangePassword":
      return t("mySettings.changePassword")
    case "PhotoView":
      return s.name
    case "HtmlPage":
      return s.title
    case "Profile":
      return t("profile.title")
    case "DeleteMessages":
      return t("select.deleteTitle", { count: s.ids.length })
    case "PinMessage":
      return t("pins.askTitle")
    case "UnpinAll":
      return t("pins.unpinAllTitle")
    case "Forward":
      return t("select.forwardTo")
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
      return channelSheetTitle(s) ?? ""
  }
}

const Body = ({ s }: { s: SheetT }) => {
  switch (s._tag) {
    case "Status":
      return <StatusSheet />
    case "AddStatusRules":
      return <AddStatusRulesSheet />
    case "NewStatusRules":
      return <NewStatusRulesSheet s={s} />
    case "StatusRuleGroup":
      return <StatusRuleGroupSheet key={s.groupId} groupId={s.groupId} />
    case "EditStatusRule":
      return <EditStatusRuleSheet key={`${s.groupId ?? "new"}-${s.ruleId}`} s={s} />
    case "EditPlace":
      return <EditPlaceSheet key={s.placeId ?? "new"} s={s} />
    case "DeleteThread":
      return <DeleteThreadSheet />
    case "DeleteMessages":
      return <DeleteMessagesSheet />
    case "PinMessage":
      return <PinMessageConfirm key={s.messageId} messageId={s.messageId} />
    case "UnpinAll":
      return <UnpinAllConfirm conversationId={s.conversationId} threadRootId={s.threadRootId} />
    case "Forward":
      return <ForwardSheet />
    case "ChangePassword":
      return <ChangePasswordSheet />
    case "HtmlPage":
      return <HtmlPageSheet />
    case "EditAutomation":
      return <GroupTask key={`${s.botId}-${s.automationId}`} s={s} />
    case "PhotoView":
      return <PhotoView s={s} />
    case "Profile":
      return <ProfileSheet key={s.id} id={s.id} />
    case "ConfirmRevoke":
      return <ConfirmRevoke s={s} />
    case "EditContact":
      return <EditContactSheet key={s.personId} s={s} />
    case "ConfirmRemoveContact":
      return <ConfirmRemoveContactSheet s={s} />
    case "ConfirmBlock":
      return <ConfirmBlockSheet s={s} />
    case "EditFolder":
      return <EditFolderSheet key={s.folderId ?? "new"} s={s} />
    case "PickPeople":
      return <PeoplePickerSheet key={`${s.target}-${s.key}`} s={s} />
    case "StickerPack":
      return <StickerPackSheet key={`${s.packId}-${s.sticker?.id}`} s={s} />
    case "StickerEditor":
      return <StickerEditorSheet key={s.sticker?.id ?? s.sources[0]?.key} s={s} />
    case "EditStickerPack":
      return <EditStickerPackSheet key={s.packId} s={s} />
    case "NewStickerPack":
      return <NewStickerPackSheet s={s} />
    case "SavedStickers":
      return <SavedStickersSheet />
    case "MySummaries":
      return <MySummariesSheet key={s.groupId} groupId={s.groupId} />
    default:
      return <ChannelSheetBody s={s} />
  }
}

/** A task opened from Group settings: the same editor, in a sheet of its own. */
const GroupTask = ({ s }: { s: Extract<SheetT, { _tag: "EditAutomation" }> }) => {
  const { store } = useSessionState()
  const bot = store.bots.find((b) => b.bot.id === s.botId)?.bot
  return bot && s.groupId ? <TaskEditor bot={bot} id={s.automationId} done={close} /> : null
}

/** `full`: on a phone the sheet is a screen, so Close becomes a Back arrow at the start, like a native header.
 *  `back`: a Back arrow before the title, to the sheet this one was opened from; on a full phone screen it is the only arrow. */
const Header = ({ title, full, back }: { title: string; full: boolean; back: (() => void) | null }) => {
  const phone = useMobile()
  return (
    <header
      className={cn(
        "flex items-center justify-between border-b border-[var(--rule)] px-5 py-3",
        back && "gap-2 ps-2",
        full &&
          "max-md:sticky max-md:top-0 max-md:z-10 max-md:justify-start max-md:gap-2 max-md:bg-[var(--bg)] max-md:px-2",
      )}
    >
      {back ? <IconButton label={t("common.back")} icon="back" onClick={back} /> : null}
      <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
      {full ? (
        <button
          type="button"
          aria-label={t("common.close")}
          className={cn(
            "inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)] max-md:order-first max-md:h-11 max-md:w-11",
            back && "max-md:hidden",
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

/** The sheet this one was opened from. A Group's own are over its settings page, which is still there under them. */
const backOf = (s: SheetT) =>
  s._tag === "StickerEditor" && s.packId
    ? () => openSheet({ _tag: "EditStickerPack", packId: s.packId!, groupId: s.groupId })
    : s._tag === "NewStatusRules"
      ? () => openSheet({ _tag: "AddStatusRules" })
      : s._tag === "EditStatusRule"
        ? () => openSheet(s.draft ?? { _tag: "StatusRuleGroup", groupId: s.groupId })
        : s._tag === "EditPlace" && s.back
          ? () => openSheet(s.back!)
          : null

export const SheetHost = () => {
  const asked = useUi((u) => u.sheet)
  const s = isGroupSheet(asked) ? null : asked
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
        className={cn(
          s?._tag === "ChangePassword" && "md:max-w-md",
          (s?._tag === "DeleteThread" ||
            s?._tag === "DeleteMessages" ||
            s?._tag === "PinMessage" ||
            s?._tag === "UnpinAll" ||
            s?._tag === "EditContact" ||
            s?._tag === "ConfirmRemoveContact" ||
            s?._tag === "ConfirmBlock") &&
            "md:max-w-md",
          (s?._tag === "Forward" || s?._tag === "Status" || s?._tag === "PickPeople") && "md:max-w-[440px]",
          s?._tag === "MySummaries" && "md:max-w-[440px]",
          s?._tag === "EditFolder" && "md:max-w-[480px]",
          (s?._tag === "AddStatusRules" ||
            s?._tag === "NewStatusRules" ||
            s?._tag === "StatusRuleGroup" ||
            s?._tag === "EditStatusRule" ||
            s?._tag === "EditPlace") &&
            "md:max-w-[520px]",
          (s?._tag === "NewChannel" ||
            s?._tag === "FindChannel" ||
            s?._tag === "ManageChannels" ||
            s?._tag === "ShowIn" ||
            s?._tag === "FollowTopics" ||
            s?._tag === "ManageTopics" ||
            s?._tag === "MovePost" ||
            s?._tag === "LinkChannel" ||
            s?._tag === "ChannelSettings") &&
            "md:max-w-[480px]",
          s?._tag === "Profile" && "md:max-w-[420px]",
          (s?._tag === "StickerPack" || s?._tag === "NewStickerPack") && "md:max-w-[420px]",
          (s?._tag === "StickerEditor" || s?._tag === "EditStickerPack" || s?._tag === "SavedStickers") &&
            "md:max-w-[480px]",
          // One size, whatever the section holds or loads.
          (bot || own || s?._tag === "EditAutomation") &&
            "flex flex-col overflow-hidden md:h-[min(680px,calc(100dvh-48px))] md:max-h-none md:w-[min(760px,calc(100vw-48px))] md:max-w-none",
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
            <Header title={titleOf(s, store)} full={full} back={backOf(s)} />
            <Body s={s} />
          </>
        ) : null}
      </Sheet>
      <GroupSheets />
      {newOpen ? <NewDialog /> : null}
    </>
  )
}
