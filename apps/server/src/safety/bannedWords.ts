// What no public place on any Nawah server takes (specs/safety/FILTER-AND-BLOCK.md §1): slurs, sexual content, anything
// sexual about minors, and clear scam phrases. Small on purpose. It is matched as whole words after folding, so one spelling
// of each is enough; plurals and other forms are words of their own.
//
// Before you add one, look for its ordinary meanings: a name, a place, a dish, a word of medicine or religion, in Arabic
// and English both, after folding too. If it has one, use a phrase or leave it out, and add that meaning to the test.

const SLURS = [
  ...["nigger", "niggers", "nigga", "niggas", "sandnigger", "sandniggers", "faggot", "faggots", "wetback", "wetbacks"],
  ...["raghead", "ragheads", "towelhead", "towelheads", "cunt", "cunts"],
  ...["شرموطة", "شراميط", "قحبة", "قحاب", "منيوك", "منيوكة", "منايك", "متناك", "متناكة", "خولات", "خنيث"],
  ...["كسمك", "كسامك", "كس أمك", "كس أم", "كس أختك", "كسختك"],
]

const SEXUAL = [
  ...["porn", "porno", "hentai", "blowjob", "blowjobs", "handjob", "handjobs", "cumshot", "cumshots", "gangbang"],
  ...["bukkake", "camgirl", "camgirls", "sexcam", "send nudes", "sex cam", "sex chat", "sex video", "sex videos"],
  ...["live sex", "free sex", "phone sex", "hot sex"],
  ...["سكس", "سكسي", "نيكني", "ينيكني", "ينيكك", "أنيكك", "ينيكها", "ممحونة", "طيز", "طيزي", "طيزك"],
]

const MINORS = [
  ...["jailbait", "lolicon", "shotacon", "teen sex", "preteen sex", "teen nudes", "preteen nudes", "child nudes"],
  ...["underage nudes", "sex with kids", "sex with children", "sex with minors"],
  ...["قاصرات للتعارف", "قاصر للتعارف", "بنات صغار للتعارف"],
]

const SCAMS = [
  ...["double your bitcoin", "double your btc", "double your crypto", "double your eth", "cash app flip"],
  ...["cashapp flip", "cloned cards", "clone cards", "cvv shop", "guaranteed daily profit", "guaranteed daily profits"],
  ...["guaranteed daily returns", "100 guaranteed profit"],
  ...["ضاعف أموالك", "ضاعف فلوسك", "أرباح يومية مضمونة", "ربح يومي مضمون", "شيخ روحاني", "لجلب الحبيب"],
]

export const BANNED_WORDS: ReadonlyArray<string> = [...SLURS, ...SEXUAL, ...MINORS, ...SCAMS]
