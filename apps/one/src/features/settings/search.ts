// Search in Settings finds the setting itself, not only its page: by its name, its page's name, or another word people use for
// it. Pure.
import type { AllKey } from "../../i18n.ts"
import type { SettingsPage } from "../../app/route.ts"
import { plain } from "../shell/find.ts"

/** What a result opens besides a page. */
export type SettingsSheet = "Status" | "Account" | "ChangePassword" | "SignOut" | "MyInvite"
const SHEETS: ReadonlyArray<string> = [
  "Status",
  "Account",
  "ChangePassword",
  "SignOut",
  "MyInvite",
] satisfies ReadonlyArray<SettingsSheet>
export const isSheet = (opens: SettingsPage | SettingsSheet): opens is SettingsSheet => SHEETS.includes(opens)

export interface Setting {
  readonly label: AllKey
  /** The heading it is listed under. */
  readonly under: AllKey
  readonly opens: SettingsPage | SettingsSheet
  /** Other words people use for it. */
  readonly more?: AllKey
}

export const SETTINGS: ReadonlyArray<Setting> = [
  { label: "find.name", under: "mySettings.profile", opens: "profile", more: "find.nameMore" },
  { label: "find.photo", under: "mySettings.profile", opens: "profile", more: "find.photoMore" },
  { label: "find.handle", under: "mySettings.profile", opens: "profile", more: "find.handleMore" },
  { label: "me.inviteTitle", under: "mySettings.profile", opens: "MyInvite", more: "find.inviteMore" },
  { label: "set.levels", under: "set.push", opens: "notifications", more: "find.levelsMore" },
  { label: "setStatus", under: "me.status", opens: "Status", more: "find.statusMore" },
  { label: "presence.dnd", under: "me.status", opens: "Account", more: "find.dndMore" },
  { label: "rules.title", under: "me.status", opens: "status-rules", more: "find.rulesMore" },
  { label: "rules.places", under: "rules.title", opens: "places", more: "find.placesMore" },
  { label: "find.push", under: "set.push", opens: "notifications", more: "find.pushMore" },
  { label: "set.hideText", under: "set.push", opens: "notifications", more: "find.hideMore" },
  { label: "set.muted", under: "set.push", opens: "notifications", more: "find.mutedMore" },
  { label: "find.pushDevices", under: "set.push", opens: "notifications", more: "find.pushDevicesMore" },
  { label: "lightOrDark", under: "set.theme", opens: "theme", more: "find.darkMore" },
  { label: "set.readyThemes", under: "set.theme", opens: "theme", more: "find.themesMore" },
  { label: "wallpaper", under: "set.theme", opens: "theme", more: "find.wallpaperMore" },
  { label: "myBubbles", under: "set.theme", opens: "theme", more: "find.bubblesMore" },
  { label: "set.shareTheme", under: "set.theme", opens: "theme", more: "find.shareMore" },
  { label: "me.language", under: "set.app", opens: "language", more: "find.languageMore" },
  { label: "set.folders", under: "set.chats", opens: "folders", more: "find.foldersMore" },
  { label: "set.stickers", under: "set.chats", opens: "stickers", more: "find.stickersMore" },
  { label: "story.settingsTitle", under: "set.chats", opens: "stories", more: "find.storiesMore" },
  { label: "feed.title", under: "set.chats", opens: "feed", more: "find.feedMore" },
  { label: "gs.deletedGroups", under: "set.chats", opens: "deleted" },
  { label: "privacy.ask.messages", under: "set.privacy", opens: "privacy-messages", more: "find.whoMore" },
  { label: "privacy.ask.lastSeen", under: "set.privacy", opens: "privacy-lastSeen", more: "find.lastSeenMore" },
  { label: "privacy.ask.photo", under: "set.privacy", opens: "privacy-photo", more: "find.whoMore" },
  { label: "privacy.ask.groupAdds", under: "set.privacy", opens: "privacy-groupAdds", more: "find.whoMore" },
  { label: "privacy.ask.search", under: "set.privacy", opens: "privacy-search", more: "find.whoMore" },
  { label: "privacy.ask.forwards", under: "set.privacy", opens: "privacy-forwards", more: "find.whoMore" },
  { label: "privacy.readReceipts", under: "set.privacy", opens: "privacy", more: "find.receiptsMore" },
  { label: "consent.settings", under: "set.privacy", opens: "ai", more: "find.aiMore" },
  { label: "blocked.title", under: "set.privacy", opens: "blocked", more: "find.blockedMore" },
  { label: "set.devices", under: "set.privacy", opens: "devices", more: "find.devicesMore" },
  { label: "password", under: "set.privacy", opens: "ChangePassword", more: "find.passwordMore" },
  { label: "del.title", under: "set.account", opens: "delete-account", more: "find.deleteMore" },
  { label: "set.botsTitle", under: "set.bots", opens: "bots", more: "find.botsMore" },
  { label: "report.mine", under: "set.privacy", opens: "decisions", more: "find.decisionsMore" },
  { label: "report.screen", under: "set.server", opens: "reports", more: "find.reportsMore" },
  { label: "set.server", under: "set.nawah", opens: "server", more: "find.serverMore" },
  { label: "set.companyGroups", under: "set.nawah", opens: "company-groups", more: "find.companyGroupsMore" },
  { label: "set.ownerTitle", under: "set.nawah", opens: "server-settings", more: "find.ownerMore" },
  { label: "words.title", under: "set.ownerTitle", opens: "server-words", more: "find.wordsMore" },
  { label: "pol.privacy", under: "set.about", opens: "about", more: "find.policiesMore" },
  { label: "set.keys", under: "set.nawah", opens: "keys", more: "find.keysMore" },
  { label: "common.signOut", under: "set.nawah", opens: "SignOut", more: "find.signOutMore" },
]

/** The settings whose words all start with, or hold, what was typed. */
export const findSettings = (
  query: string,
  shown: (s: Setting) => boolean,
  words: (key: AllKey) => string,
): ReadonlyArray<Setting> => {
  const asked = plain(query).split(/\s+/).filter(Boolean)
  if (asked.length === 0) return []
  return SETTINGS.filter((s) => {
    const all = plain([s.label, s.under, ...(s.more ? [s.more] : [])].map(words).join(" "))
    return shown(s) && asked.every((w) => all.includes(w))
  })
}
