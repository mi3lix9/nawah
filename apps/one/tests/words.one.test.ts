import {
  agentAr,
  agentEn,
  clientAr,
  clientEn,
  consentAr,
  consentEn,
  reportAr,
  reportEn,
  templateAr,
  templateEn,
} from "@nawah/client"
import { parityIssues } from "@nawah/ui/i18n"
import { expect, test } from "one/test"
import { startAr, startEn } from "../src/features/auth/words.ts"
import { botAr, botEn } from "../src/features/bot/words.ts"
import { feedAr, feedEn } from "../src/features/channels/words.ts"
import { groupAr, groupEn } from "../src/features/group/words.ts"
import { newBotAr, newBotEn } from "../src/features/new/words.ts"
import { reportScreensAr, reportScreensEn } from "../src/features/reports/words.ts"
import { settingsAr, settingsEn } from "../src/features/settings/words.ts"
import { webAr, webEn } from "../src/i18n.ts"

test("no list of words takes a name another list has: the last one would quietly win", () => {
  for (const lists of [
    {
      clientEn,
      agentEn,
      templateEn,
      consentEn,
      webEn,
      botEn,
      newBotEn,
      groupEn,
      feedEn,
      startEn,
      settingsEn,
      reportEn,
      reportScreensEn,
    },
    {
      clientAr,
      agentAr,
      templateAr,
      consentAr,
      webAr,
      botAr,
      newBotAr,
      groupAr,
      feedAr,
      startAr,
      settingsAr,
      reportAr,
      reportScreensAr,
    },
  ]) {
    const seen = new Map<string, string>()
    const twice: Array<string> = []
    for (const [list, words] of Object.entries(lists))
      for (const key of Object.keys(words)) {
        const first = seen.get(key)
        // Longer here on purpose: a card has room for "done".
        if (key === "todo.progress") continue
        if (first) twice.push(`${key}: ${first}, ${list}`)
        else seen.set(key, list)
      }
    expect(twice).toEqual([])
  }
})

test("Bots, New Bot and reporting say everything in both languages", () => {
  expect(parityIssues(botEn, botAr)).toEqual([])
  expect(parityIssues(newBotEn, newBotAr)).toEqual([])
  expect(parityIssues(reportScreensEn, reportScreensAr)).toEqual([])
})
