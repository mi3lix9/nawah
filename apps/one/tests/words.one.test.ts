// The words of features that keep a file of their own: every one is there in Arabic, with its plural forms and holes.
import { parityIssues } from "@nawah/ui/i18n"
import { expect, test } from "one/test"
import { botAr, botEn } from "../src/features/bot/words.ts"
import { newBotAr, newBotEn } from "../src/features/new/words.ts"

test("Bots and New Bot say everything in both languages", () => {
  expect(parityIssues(botEn, botAr)).toEqual([])
  expect(parityIssues(newBotEn, newBotAr)).toEqual([])
})
