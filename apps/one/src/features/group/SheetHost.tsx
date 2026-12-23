// Port of apps/web/src/features/group/sheets.ts (SheetView): frames `ui.sheet` in the app's Sheet (a native sheet on
// Android/iOS) with its header, and draws its body. Bodies owned by other features take no props and read `ui.sheet`.
import { useWindowSize } from "one"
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
import { NewPostSheet, PostTagsSheet } from "../forum/sheets.tsx"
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
import { GroupSettings } from "./GroupSettings.tsx"
import { EditConnectionSheet } from "../agents/ConnectionSheet.tsx"
import { ApplyTemplateSheet } from "../agents/Templates.tsx"
import { ChannelSheetBody, channelSheetTitle } from "../channels/sheets.tsx"
import {
  AddMembers,
  AddRoom,
  ConfirmRevoke,
  DeleteRoom,
  PhotoView,
  RemoveMember,
  RoomSettings,
  SectionSettings,
} from "./sheets.tsx"
import { StickerPackSheet } from "../stickers/PackSheet.tsx"
import { EditStickerPackSheet, SavedStickersSheet } from "../stickers/PackPage.tsx"
import { StickerEditorSheet } from "../stickers/StickerEditor.tsx"
import { NewStickerPackSheet } from "../stickers/StickersPage.tsx"
import { PinMessageConfirm, UnpinAllConfirm } from "../conversation/pins/Pins.tsx"
import { MySummariesSheet } from "../summaries/MySummaries.tsx"

const close = () => openSheet(null)

const titleOf = (s: SheetT, roomName: string, store: Store) => {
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
    case "RoomSettings":
      return `#${roomName}`
    case "SectionSettings":
      return s.sectionId === null ? t("newSection") : t("section")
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
    case "AddMembers":
      return t("addMembers")
    case "AddRoom":
      return t("group.addRoom")
    case "GroupSettings":
      return t("settings.title")
    case "ConfirmRevoke":
      return t("me.revokeTitle", { name: s.name })
    case "DeleteThread":
      return t("threads.delete")
    case "NewPost":
      return t("forum.newPost")
    case "PostTags":
      return t("forum.editTags")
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
    case "DeleteRoom":
      return t("deleteRoom")
    case "RemoveMember":
      return t("members.remove")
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
    case "EditConnection":
      return s.connectionId === null ? t("ag.addConn", { kind: t(`ag.conn.${s.kind}`) }) : t("ag.connection")
    case "ApplyTemplate":
      return t("ag.template")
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
    case "NewPost":
      return <NewPostSheet key={s.conversationId} s={s} />
    case "PostTags":
      return <PostTagsSheet key={s.rootId} s={s} />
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
    case "EditConnection":
      return <EditConnectionSheet key={`${s.groupId}-${s.connectionId}-${s.kind}`} s={s} />
    case "ApplyTemplate":
      return <ApplyTemplateSheet key={s.templateId} s={s} />
    case "PhotoView":
      return <PhotoView s={s} />
    case "Profile":
      return <ProfileSheet key={s.id} id={s.id} />
    case "ConfirmRevoke":
      return <ConfirmRevoke s={s} />
    case "AddMembers":
      return <AddMembers s={s} />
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
    case "RoomSettings":
      return <RoomSettings key={s.roomId} s={s} />
    case "SectionSettings":
      return <SectionSettings key={s.sectionId ?? "new"} s={s} />
    case "DeleteRoom":
      return <DeleteRoom s={s} />
    case "RemoveMember":
      return <RemoveMember s={s} />
    case "AddRoom":
      return <AddRoom s={s} />
    case "MySummaries":
      return <MySummariesSheet key={s.groupId} groupId={s.groupId} />
    case "GroupSettings":
      return <GroupSettings key={s.groupId} groupId={s.groupId} tab={s.tab} />
    default:
      return <ChannelSheetBody s={s} />
  }
}

/** A task opened from Group settings: the same editor, in a sheet of its own. */
const GroupTask = ({ s }: { s: Extract<SheetT, { _tag: "EditAutomation" }> }) => {
  const { store } = useSessionState()
  const bot = store.bots.find((b) => b.bot.id === s.botId)?.bot
  const back = backOf(s)
  return bot && back ? <TaskEditor bot={bot} id={s.automationId} done={back} /> : null
}

/** `full`: on a phone the sheet is a screen, so Close becomes a Back arrow at the start, like a native header.
 *  `back`: a Back arrow before the title, to the sheet this one was opened from; on a full phone screen it is the only arrow. */
const Header = ({ title, full, back }: { title: string; full: boolean; back: (() => void) | null }) => {
  const phone = useWindowSize().width < 768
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

/** A pack opened from Group settings goes back there; a sticker's editor, to its pack. */
const stickersBack = (s: SheetT) =>
  (s._tag === "EditStickerPack" || s._tag === "NewStickerPack") && s.groupId
    ? () => openSheet({ _tag: "GroupSettings", groupId: s.groupId!, tab: "stickers" })
    : s._tag === "StickerEditor" && s.packId
      ? () => openSheet({ _tag: "EditStickerPack", packId: s.packId!, groupId: s.groupId })
      : null

/** Room and section editors opened from Group settings go back to it; opened elsewhere, Back closes them. */
const backOf = (s: SheetT) =>
  stickersBack(s) ??
  ((s._tag === "RoomSettings" || s._tag === "SectionSettings") && s.fromGroup
    ? () => openSheet({ _tag: "GroupSettings", groupId: s.groupId, tab: "rooms" })
    : s._tag === "NewStatusRules"
      ? () => openSheet({ _tag: "AddStatusRules" })
      : s._tag === "EditStatusRule"
        ? () => openSheet(s.draft ?? { _tag: "StatusRuleGroup", groupId: s.groupId })
        : s._tag === "EditPlace" && s.back
          ? () => openSheet(s.back!)
          : s._tag === "EditAutomation" && s.groupId
            ? () => openSheet({ _tag: "GroupSettings", groupId: s.groupId!, tab: "automations" })
            : s._tag === "EditConnection"
              ? () => openSheet({ _tag: "GroupSettings", groupId: s.groupId, tab: "connections" })
              : s._tag === "ApplyTemplate"
                ? () => openSheet({ _tag: "GroupSettings", groupId: s.groupId, tab: "templates" })
                : null)

export const SheetHost = () => {
  const s = useUi((u) => u.sheet)
  const newOpen = useUi((u) => u.newOpen)
  const { store } = useSessionState()
  const roomName =
    s?._tag === "RoomSettings"
      ? (store.groups[s.groupId]?.rooms.find((r) => r.room.id === s.roomId)?.room.name ?? "")
      : ""
  // Bot settings draw their own header and body, and Back (Android's too) goes through their pages before it closes.
  const bot = asBotSettings(s)
  const phone = useWindowSize().width < 768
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
  const full =
    bot !== null ||
    own !== null ||
    s?._tag === "EditAutomation" ||
    s?._tag === "GroupSettings" ||
    s?._tag === "HtmlPage" ||
    s?._tag === "RoomSettings" ||
    s?._tag === "SectionSettings"
  return (
    <>
      {/* Keyed by mode: a phone presents full and plain sheets differently, and changing an open Dialog's
          presentation closes it (Group settings → Delete room). */}
      <Sheet
        key={full ? "full" : "plain"}
        label={s ? titleOf(s, roomName, store) : t("dialog")}
        open={s !== null}
        onCancel={cancel}
        full={full}
        className={cn(
          s?._tag === "ChangePassword" && "md:max-w-md",
          (s?._tag === "DeleteThread" ||
            s?._tag === "DeleteRoom" ||
            s?._tag === "RemoveMember" ||
            s?._tag === "DeleteMessages" ||
            s?._tag === "PinMessage" ||
            s?._tag === "UnpinAll" ||
            s?._tag === "EditContact" ||
            s?._tag === "ConfirmRemoveContact" ||
            s?._tag === "ConfirmBlock") &&
            "md:max-w-md",
          (s?._tag === "Forward" || s?._tag === "Status" || s?._tag === "PickPeople" || s?._tag === "PostTags") &&
            "md:max-w-[440px]",
          s?._tag === "NewPost" && "md:max-w-[520px]",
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
          (s?._tag === "EditConnection" || s?._tag === "ApplyTemplate") &&
            "md:max-h-[calc(100dvh-48px)] md:max-w-[560px]",
          // One size, whatever the section holds or loads.
          (bot || own || s?._tag === "EditAutomation") &&
            "flex flex-col overflow-hidden md:h-[min(680px,calc(100dvh-48px))] md:max-h-none md:w-[min(760px,calc(100vw-48px))]",
          s?._tag === "GroupSettings" && "md:h-[min(720px,85vh)] md:w-[min(720px,calc(100vw-48px))]",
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
            <Header title={titleOf(s, roomName, store)} full={full} back={backOf(s)} />
            <Body s={s} />
          </>
        ) : null}
      </Sheet>
      {newOpen ? <NewDialog /> : null}
    </>
  )
}
