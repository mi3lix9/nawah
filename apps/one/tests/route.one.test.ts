import { expect, test } from "one/test"
import { conversationHref, parseRoute, roomHref, settingsRoute } from "../src/app/route.ts"

test("parseRoute reads the web's URLs", () => {
  expect(parseRoute("/")).toEqual({ _tag: "Home" })
  expect(parseRoute("/c/c_1")).toEqual({ _tag: "Conversation", conversationId: "c_1" })
  expect(parseRoute("/g/g_1/r/r_2?fake=1")).toEqual({ _tag: "Room", groupId: "g_1", roomId: "r_2" })
  expect(parseRoute("/settings/security")).toEqual({ _tag: "SettingsPage", page: "security" })
  expect(parseRoute("/settings/nope")).toEqual({ _tag: "NotFound" })
  expect(parseRoute("/c/c_1/extra")).toEqual({ _tag: "NotFound" })
  expect(settingsRoute(parseRoute("/me"))).toEqual({ page: null })
})

test("hrefs round-trip through parseRoute", () => {
  expect(parseRoute(conversationHref("c/odd id"))).toEqual({ _tag: "Conversation", conversationId: "c/odd id" })
  expect(parseRoute(roomHref("g_1", "r_2"))).toEqual({ _tag: "Room", groupId: "g_1", roomId: "r_2" })
})
