import { init } from "./0001_init.ts"
import { ticketSession } from "./0002_ticket_session.ts"
import { sessionsPersonIndex } from "./0003_sessions_person_index.ts"
import { roomNameUnique } from "./0004_room_name_unique.ts"
import { botTurnThreadRoot } from "./0005_bot_turn_thread_root.ts"
import { accounts } from "./0006_accounts.ts"
import { groupsOnly } from "./0007_groups_only.ts"
import { threadTitles } from "./0008_thread_titles.ts"
import { accountPhotos } from "./0009_account_photos.ts"
import { replyTo } from "./0010_reply_to.ts"
import { sessions } from "./0011_sessions.ts"
import { receipts } from "./0012_receipts.ts"
import { receiptLogPruneIndex } from "./0013_receipt_log_prune_index.ts"
import { botModeQuestions } from "./0014_bot_mode_questions.ts"
import { roomIcons } from "./0015_room_icons.ts"
import { threadState } from "./0016_thread_state.ts"
import { botChatMode } from "./0017_bot_chat_mode.ts"
import { threadSubscriptions } from "./0018_thread_subscriptions.ts"
import { forwardedFrom } from "./0019_forwarded_from.ts"
import { botTurnsT3Thread } from "./0020_bot_turns_t3_thread.ts"
import { openBotThreads } from "./0021_open_bot_threads.ts"
import { guestBots } from "./0022_guest_bots.ts"
import { richContent } from "./0023_rich_content.ts"
import { groupRoles } from "./0024_group_roles.ts"
import { roomOverwrites } from "./0025_room_overwrites.ts"
import { contactsPrivacy } from "./0026_contacts_privacy.ts"
import { botAccess } from "./0027_bot_access.ts"
import { botRunners } from "./0028_bot_runners.ts"
import { groupNotices } from "./0029_group_notices.ts"
import { chatFolders } from "./0030_chat_folders.ts"
import { roomKinds } from "./0031_room_kinds.ts"
import { channels } from "./0034_channels.ts"
import { stories } from "./0032_stories.ts"
import { messagePins } from "./0033_message_pins.ts"
import { linkPreviews } from "./0035_link_previews.ts"
import { statusRules } from "./0036_status_rules.ts"
import { teamRuns } from "./0038_team_runs.ts"
import { connections } from "./0039_connections.ts"
import { automations } from "./0037_automations.ts"
import { botPlatformFixes } from "./0040_bot_platform_fixes.ts"
import { pageImages } from "./0041_page_images.ts"
import { savedPosts } from "./0042_saved_posts.ts"
import { serverState } from "./0043_server_state.ts"
import { emailCodes } from "./0044_email_codes.ts"
import { messageAge } from "./0045_message_age.ts"
import { stickers } from "./0046_stickers.ts"
import { botOwnerComputer } from "./0047_bot_owner_computer.ts"
import { botKinds } from "./0048_bot_kinds.ts"
import { botTemplates } from "./0049_bot_templates.ts"
import { templateGallery } from "./0050_template_gallery.ts"
import { botSummaries } from "./0051_bot_summaries.ts"
import { push } from "./0052_push.ts"
import { botAvatars } from "./0053_bot_avatars.ts"
import { levelsAndInvites } from "./0054_levels_and_invites.ts"
import { messageSearch } from "./0055_message_search.ts"
import { deletedGroups } from "./0056_deleted_groups.ts"
import { invitesAndMembers } from "./0057_invites_and_members.ts"
import { hiddenAndShared } from "./0058_hidden_and_shared.ts"
import { chatRequests } from "./0059_chat_requests.ts"
import { dndByHand } from "./0060_dnd_by_hand.ts"
import { hideBotThreads } from "./0061_hide_bot_threads.ts"
import { dataCleanup } from "./0070_data_cleanup.ts"
import { policyAgreements } from "./0071_policy_agreements.ts"
import { filterWords } from "./0072_filter_words.ts"
import { botConsent } from "./0073_bot_consent.ts"
import { accountDeletion } from "./0074_account_deletion.ts"
import { reports } from "./0077_reports.ts"
import { policyNotice } from "./0078_policy_notice.ts"

export const migrations = {
  "0001_init": init,
  "0002_ticket_session": ticketSession,
  "0003_sessions_person_index": sessionsPersonIndex,
  "0004_room_name_unique": roomNameUnique,
  "0005_bot_turn_thread_root": botTurnThreadRoot,
  "0006_accounts": accounts,
  "0007_groups_only": groupsOnly,
  "0008_thread_titles": threadTitles,
  "0009_account_photos": accountPhotos,
  "0010_reply_to": replyTo,
  "0011_sessions": sessions,
  "0012_receipts": receipts,
  "0013_receipt_log_prune_index": receiptLogPruneIndex,
  "0014_bot_mode_questions": botModeQuestions,
  "0015_room_icons": roomIcons,
  "0016_thread_state": threadState,
  "0017_bot_chat_mode": botChatMode,
  "0018_thread_subscriptions": threadSubscriptions,
  "0019_forwarded_from": forwardedFrom,
  "0020_bot_turns_t3_thread": botTurnsT3Thread,
  "0021_open_bot_threads": openBotThreads,
  "0022_guest_bots": guestBots,
  "0023_rich_content": richContent,
  "0024_group_roles": groupRoles,
  "0025_room_overwrites": roomOverwrites,
  "0026_contacts_privacy": contactsPrivacy,
  "0027_bot_access": botAccess,
  "0028_bot_runners": botRunners,
  "0029_group_notices": groupNotices,
  "0030_chat_folders": chatFolders,
  "0031_room_kinds": roomKinds,
  "0034_channels": channels,
  "0032_stories": stories,
  "0033_message_pins": messagePins,
  "0035_link_previews": linkPreviews,
  "0036_status_rules": statusRules,
  "0038_team_runs": teamRuns,
  "0039_connections": connections,
  "0037_automations": automations,
  "0040_bot_platform_fixes": botPlatformFixes,
  "0041_page_images": pageImages,
  "0042_saved_posts": savedPosts,
  "0043_server_state": serverState,
  "0044_email_codes": emailCodes,
  "0045_message_age": messageAge,
  "0046_stickers": stickers,
  "0047_bot_owner_computer": botOwnerComputer,
  "0048_bot_kinds": botKinds,
  "0049_bot_templates": botTemplates,
  "0050_template_gallery": templateGallery,
  "0051_bot_summaries": botSummaries,
  "0052_push": push,
  "0053_bot_avatars": botAvatars,
  "0054_levels_and_invites": levelsAndInvites,
  "0055_message_search": messageSearch,
  "0056_deleted_groups": deletedGroups,
  "0057_invites_and_members": invitesAndMembers,
  "0058_hidden_and_shared": hiddenAndShared,
  "0059_chat_requests": chatRequests,
  "0060_dnd_by_hand": dndByHand,
  "0061_hide_bot_threads": hideBotThreads,
  "0070_data_cleanup": dataCleanup,
  "0071_policy_agreements": policyAgreements,
  "0072_filter_words": filterWords,
  "0073_bot_consent": botConsent,
  "0074_account_deletion": accountDeletion,
  "0077_reports": reports,
  "0078_policy_notice": policyNotice,
}
