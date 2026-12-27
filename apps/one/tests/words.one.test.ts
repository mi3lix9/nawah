import { expect, test } from "one/test"
import { startEn } from "../src/features/auth/words.ts"
import { feedEn } from "../src/features/channels/words.ts"
import { groupEn } from "../src/features/group/words.ts"
import { newBotEn } from "../src/features/new/words.ts"
import { settingsEn } from "../src/features/settings/words.ts"
import { webEn } from "../src/i18n.ts"

test("no area gives another one's words a second meaning", () => {
  const keys = [webEn, newBotEn, groupEn, feedEn, startEn, settingsEn].flatMap(Object.keys)
  expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
})
