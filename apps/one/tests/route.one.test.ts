import { expect, test } from "one/test"
import {
  channelHref,
  channelInviteHref,
  contactsHref,
  feedHref,
  groupChannelHref,
  groupSettingsHref,
  conversationHref,
  NEW,
  parseRoute,
  placeHref,
  personHref,
  privacyKeyOf,
  roomHref,
  ruleHref,
  ruleSetHref,
  settingsRoute,
  settingsRow,
  sideOf,
  withSide,
} from "../src/app/route.ts"

test("parseRoute reads the web's URLs", () => {
  expect(parseRoute("/")).toEqual({ _tag: "Home" })
  expect(parseRoute("/company")).toEqual({ _tag: "Company" })
  expect(parseRoute("/company/x")).toEqual({ _tag: "NotFound" })
  expect(parseRoute("/c/c_1")).toEqual({ _tag: "Conversation", conversationId: "c_1" })
  expect(parseRoute("/g/g_1/r/r_2?fake=1")).toEqual({ _tag: "Room", groupId: "g_1", roomId: "r_2" })
  expect(parseRoute("/stickers/sp_1")).toEqual({ _tag: "StickerPack", packId: "sp_1" })
  expect(parseRoute("/settings/stickers")).toEqual({ _tag: "SettingsPage", page: "stickers" })
  expect(parseRoute("/settings/nope")).toEqual({ _tag: "NotFound" })
  expect(parseRoute("/c/c_1/extra")).toEqual({ _tag: "NotFound" })
  expect(settingsRoute(parseRoute("/me"))).toEqual({ page: null })
})

test("Group settings has an address for each page", () => {
  const at = (path: string) => parseRoute(`/g/g_1/settings${path}`)
  const none = { _tag: "GroupSettings", groupId: "g_1", page: null, id: null, part: null }
  expect(at("")).toEqual(none)
  expect(at("/members")).toEqual({ ...none, page: "members" })
  expect(at("/roles/ro_1")).toEqual({ ...none, page: "roles", id: "ro_1" })
  expect(parseRoute(groupSettingsHref("g_1", "rooms", "r 1", "can"))).toEqual({
    ...none,
    page: "rooms",
    id: "r 1",
    part: "can",
  })
  for (const wrong of ["/nope", "/members/p_1", "/sections", "/roles/ro_1/can", "/rooms/r_1/nope"])
    expect(at(wrong)).toEqual({ _tag: "NotFound" })
})

test("the Contacts tab has its own URL, outside Settings", () => {
  expect(parseRoute(contactsHref)).toEqual({ _tag: "Contacts" })
  expect(parseRoute(personHref("p_1"))).toEqual({ _tag: "Person", personId: "p_1" })
  expect(parseRoute("/contacts/p_1/x")).toEqual({ _tag: "NotFound" })
  expect(settingsRoute(parseRoute(contactsHref))).toBe(null)
})

test("hrefs round-trip through parseRoute", () => {
  expect(parseRoute(conversationHref("c/odd id"))).toEqual({ _tag: "Conversation", conversationId: "c/odd id" })
  expect(parseRoute(roomHref("g_1", "r_2"))).toEqual({ _tag: "Room", groupId: "g_1", roomId: "r_2" })
})

test("Settings pages that moved still open from their old addresses", () => {
  expect(parseRoute("/settings/security")).toEqual({ _tag: "SettingsPage", page: "privacy" })
  expect(parseRoute("/settings/chat")).toEqual({ _tag: "SettingsPage", page: "theme" })
  expect(parseRoute("/settings/computers")).toEqual({ _tag: "SettingsPage", page: "bots" })
  expect(parseRoute("/settings/contacts")).toEqual({ _tag: "Contacts" })
})

test("a rule set, its rule and a place have addresses of their own", () => {
  expect(parseRoute(ruleSetHref("sg_1"))).toEqual({ _tag: "SettingsPage", page: "status-rules", id: "sg_1" })
  expect(parseRoute(ruleHref(NEW, "r 1"))).toEqual({
    _tag: "SettingsPage",
    page: "status-rules",
    id: "new",
    rule: "r 1",
  })
  expect(parseRoute(placeHref("pl_1"))).toEqual({ _tag: "SettingsPage", page: "places", id: "pl_1" })
  expect(parseRoute("/settings/places/pl_1/x")).toEqual({ _tag: "NotFound" })
  expect(parseRoute("/settings/theme/x")).toEqual({ _tag: "NotFound" })
})

test("which row of the list a page is under", () => {
  expect(parseRoute("/settings/privacy-groupAdds")).toEqual({ _tag: "SettingsPage", page: "privacy-groupAdds" })
  expect(privacyKeyOf("privacy-lastSeen")).toBe("lastSeen")
  expect(privacyKeyOf("theme")).toBe(null)
  expect(settingsRow("privacy-photo")).toBe("privacy")
  expect(settingsRow("places")).toBe("status-rules")
  expect(settingsRow("blocked")).toBe("blocked")
})

test("channel and Feed URLs", () => {
  expect(parseRoute(feedHref)).toEqual({ _tag: "Feed" })
  expect(parseRoute(channelHref("ch_1"))).toEqual({ _tag: "Channel", channelId: "ch_1", from: "chats" })
  expect(parseRoute(channelHref("ch_1", "feed"))).toEqual({ _tag: "Channel", channelId: "ch_1", from: "feed" })
  expect(parseRoute(groupChannelHref("g_1", "ch_1"))).toEqual({
    _tag: "GroupChannel",
    groupId: "g_1",
    channelId: "ch_1",
  })
  expect(parseRoute(channelInviteHref("abc"))).toEqual({ _tag: "ChannelInvite", code: "abc" })
  expect(parseRoute("/settings/feed")).toEqual({ _tag: "SettingsPage", page: "feed" })
})

test("a Channel's own pages stand in the side pane, in the address", () => {
  const topics = { _tag: "channel", page: "topics" } as const
  expect(withSide("/feed/ch_1", { _tag: "channel", page: "about" })).toBe("/feed/ch_1?side=channel")
  expect(withSide("/feed/ch_1", topics)).toBe("/feed/ch_1?side=channel-topics")
  expect(sideOf({ side: "channel-topics" })).toEqual(topics)
  expect(sideOf({ side: "channel-nope" })).toBe(null)
})
