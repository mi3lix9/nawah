import { expect, test } from "one/test"
import {
  contactsHref,
  conversationHref,
  parseRoute,
  privacyKeyOf,
  roomHref,
  settingsRoute,
  underSecurity,
} from "../src/app/route.ts"

test("parseRoute reads the web's URLs", () => {
  expect(parseRoute("/")).toEqual({ _tag: "Home" })
  expect(parseRoute("/c/c_1")).toEqual({ _tag: "Conversation", conversationId: "c_1" })
  expect(parseRoute("/g/g_1/r/r_2?fake=1")).toEqual({ _tag: "Room", groupId: "g_1", roomId: "r_2" })
  expect(parseRoute("/settings/security")).toEqual({ _tag: "SettingsPage", page: "security" })
  expect(parseRoute("/settings/nope")).toEqual({ _tag: "NotFound" })
  expect(parseRoute("/c/c_1/extra")).toEqual({ _tag: "NotFound" })
  expect(settingsRoute(parseRoute("/me"))).toEqual({ page: null })
})

test("the Contacts tab has its own URL, outside Settings", () => {
  expect(parseRoute(contactsHref)).toEqual({ _tag: "Contacts" })
  expect(parseRoute("/contacts/x")).toEqual({ _tag: "NotFound" })
  expect(settingsRoute(parseRoute(contactsHref))).toBe(null)
})

test("hrefs round-trip through parseRoute", () => {
  expect(parseRoute(conversationHref("c/odd id"))).toEqual({ _tag: "Conversation", conversationId: "c/odd id" })
  expect(parseRoute(roomHref("g_1", "r_2"))).toEqual({ _tag: "Room", groupId: "g_1", roomId: "r_2" })
})

test("Contacts, Blocked people and the privacy rule pages are Settings pages under Privacy and Security", () => {
  expect(parseRoute("/settings/contacts")).toEqual({ _tag: "SettingsPage", page: "contacts" })
  expect(parseRoute("/settings/privacy-groupAdds")).toEqual({ _tag: "SettingsPage", page: "privacy-groupAdds" })
  expect(privacyKeyOf("privacy-lastSeen")).toBe("lastSeen")
  expect(privacyKeyOf("contacts")).toBe(null)
  expect(underSecurity("blocked")).toBe(true)
  expect(underSecurity("privacy-photo")).toBe(true)
  expect(underSecurity("security")).toBe(false)
})
