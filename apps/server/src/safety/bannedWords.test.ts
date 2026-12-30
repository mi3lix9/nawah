import { filterEntry, makeWordFilter } from "@nawah/contracts"
import { describe, expect, it } from "vitest"
import { BANNED_WORDS } from "./bannedWords.ts"

const refuses = makeWordFilter(BANNED_WORDS)

describe("Nawah's own list", () => {
  it("has each entry once, and only entries that match something", () => {
    const keys = BANNED_WORDS.map((w) => filterEntry(w)?.key)
    expect(keys).not.toContain(undefined)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it.each([
    "you N1gger",
    "FAGGOT!",
    "p0rn here",
    "P\u200bo\u200br\u200bn",
    "send   nudes",
    "Teen sex",
    "Double your Bitcoin today",
    "100% guaranteed profit",
    "شَرْموطَة",
    "شـــرموطه",
    "يا ابن الشرموطة",
    "وشراميط",
    "كسسسمك",
    "كُس أُمّك",
    "سكـس",
    "الشيخ: شيخ روحاني لجلب الحبيب",
    "ضاعِف أموالك",
  ])("refuses: %s", (text) => expect(refuses(text)).toBe(true))

  // Each of these is one spelling, prefix or folding away from something that is, or could have been, on the list.
  it.each([
    // Places
    ["Scunthorpe, Essex, Sussex, Middlesex, Penistone, Cockermouth, Clitheroe"],
    ["Dildo, Newfoundland and Labrador"],
    ["Niger, Nigeria and the Niger River"],
    ["Montenegro and Río Negro"],
    ["بحيرة إيري في أمريكا"],
    ["ولاية بورنو في نيجيريا"],
    ["النيجر ونيجيريا والجبل الأسود"],
    ["مدينة القحمة وحي الشرائع"],
    // Names
    ["Dick Van Dyke, Kike Hernández, Loli, Randy Coon, Philip Hancock, Wang, Fanny"],
    ["نيك وإيرك وأنيك وأليكس، وجيسون بورن"],
    ["عائلة العبيد وآل عبيد وإسحاق وأوزبك"],
    // Medicine and the body
    ["anal fissure, breast cancer, penis, vagina, sexual health, sex: female, rectal exam, homosexual"],
    ["سرطان الثدي والمهبل والشرج والصحة الجنسية والأمراض المنقولة جنسيا"],
    ["Child sexual abuse: call the helpline. Sex education for teens."],
    // Religion
    ["بلغ السيل الزبى"],
    ["وآتينا داود زبورا، جاءوا بالبينات والزبر"],
    ["إخوانكم خولكم جعلهم الله تحت أيديكم"],
    ["حكم الزنا واللواط والسحاق والدعارة في الإسلام"],
    ["جلباب وحبيب الله صلى الله عليه وسلم"],
    ["عبيد الله، وما ملكت أيمانكم، والخنثى في الفقه"],
    ["the whore of Babylon; Sodom and Gomorrah; circumcision"],
    // Everyday words
    ["خوّل المدير الموظف، وخولة وخوله"],
    ["بكسل، فاكس، بوكس، كسر، كسم الفستان، مكسب، نكسة، كسب أم خسر"],
    ["طيزان"],
    ["ضاعف جهدك. أرباح الشركة هذا العام مضمونة"],
    ["a cocktail, a chink in the armour, a manual transmission, en retard, a Maine Coon cat"],
    ["Slutet är nära, slut på dagen"],
    ["Never share your seed phrase. There are no guaranteed returns."],
    ["XXL and XXX-Large, Super Bowl XXX"],
    ["class assignment, passion, grape, therapist, analysis, title, Hitachi"],
    ["the A55 road, 5531008, S3 bucket, k1ng"],
  ])("takes: %s", (text) => expect(refuses(text)).toBe(false))
})
