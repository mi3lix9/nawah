// What a server refuses on a Group's pages, in Arabic. It writes these in English and sends no code, so they are known by
// their text (as in authWords.ts); one this app doesn't know keeps the server's words. Those about an invite aren't here:
// the invite's page reads them (`inviteProblem`) and has words of its own.
import { locale } from "@nawah/ui/i18n"
import { type clientEn, tClient } from "./messages.ts"

const AR: Readonly<Record<string, string>> = {
  // Rooms, Sections and tags
  "A room with this name exists": "في المجموعة غرفة بهذا الاسم. اختر اسمًا آخر.",
  "A Group needs at least one room": "تحتاج المجموعة إلى غرفة واحدة على الأقل",
  "Section is not in this Group": "لم يعد هذا القسم في المجموعة",
  "Only a forum room has tags": "الوسوم لغرف المنتدى فقط",
  "Only a forum Post has tags": "الوسوم لمنشورات المنتدى فقط",
  "Pick tags from this room's tags": "اختر من وسوم هذه الغرفة",
  "Unknown tag": "لم يعد هذا الوسم هنا",
  "A tag is listed twice": "تكرّر أحد الوسوم",
  "Two tags have this name": "لوسمين الاسم نفسه. غيّر أحدهما.",
  "Pick a room of this Group": "اختر غرفة من هذه المجموعة",
  "That room isn't in the Group": "ليست هذه الغرفة في المجموعة",
  // Roles and permissions
  "A role with this name exists": "في المجموعة دور بهذا الاسم. اختر اسمًا آخر.",
  "This name is used by a Group mention": "هذا الاسم محجوز لإشارات المجموعة. اختر اسمًا آخر.",
  "A role is not in this Group": "لم يعد أحد الأدوار في المجموعة",
  "@everyone can't be renamed": "لا يمكن تغيير اسم دور الجميع",
  "@everyone can't be deleted": "لا يمكن حذف دور الجميع",
  "@everyone stays at the bottom": "يبقى دور الجميع في الأسفل",
  "Everyone holds @everyone": "دور الجميع لكل عضو",
  "You can only create roles below your highest role": "لا يمكنك أن تنشئ إلا أدوارًا أدنى من أعلى أدوارك",
  "You can only edit roles below your highest role": "لا يمكنك أن تعدّل إلا الأدوار الأدنى من أعلى أدوارك",
  "You can only change roles below your highest role": "لا يمكنك أن تغيّر إلا الأدوار الأدنى من أعلى أدوارك",
  "You can only delete roles below your highest role": "لا يمكنك أن تحذف إلا الأدوار الأدنى من أعلى أدوارك",
  "You can only move roles below your highest role": "لا يمكنك أن تنقل إلا الأدوار الأدنى من أعلى أدوارك",
  "You can only move a role to a place below your highest role": "لا يمكنك نقل الدور إلا إلى مكان أدنى من أعلى أدوارك",
  "You can only give or take roles below your highest role": "لا يمكنك أن تمنح أو تسحب إلا الأدوار الأدنى من أعلى أدوارك",
  "You can only give permissions you hold yourself": "لا يمكنك أن تمنح إلا ما تملكه أنت من صلاحيات",
  "You can only allow permissions you hold yourself": "لا يمكنك أن تسمح إلا بما تملكه أنت من صلاحيات",
  "Only room permissions can be allowed or denied here": "لا يُسمح هنا أو يُمنع إلا ما يخص الغرف",
  "A permission can't be both allowed and denied": "لا يمكن السماح بالشيء ومنعه معًا",
  // People and Bots
  "Not a member of this Group": "لست عضوًا في هذه المجموعة",
  "A member is not in this Group": "لم يعد أحد الأعضاء في المجموعة",
  "They left this Group": "غادر هذه المجموعة، ولا يعود إلا برابط دعوة",
  "You are already a member": "أنت عضو هنا من قبل",
  "You can only change members whose highest role is below yours":
    "لا يمكنك أن تغيّر إلا من أعلى أدواره أدنى من أعلى أدوارك",
  "You can only remove members whose highest role is below yours":
    "لا يمكنك أن تزيل إلا من أعلى أدواره أدنى من أعلى أدوارك",
  "You can only ban members whose highest role is below yours": "لا يمكنك أن تحظر إلا من أعلى أدواره أدنى من أعلى أدوارك",
  "You can't ban yourself": "لا يمكنك حظر نفسك",
  "The owner can't be banned": "لا يمكن حظر المالك",
  "The owner can't be removed": "لا يمكن إزالة المالك",
  "The owner can't leave their Group": "لا يمكن للمالك أن يغادر مجموعته. سلّمها لغيرك أولًا.",
  "Ask an admin to remove you": "اطلب من مشرف إزالتك",
  "Only the Bot's owner can add it": "لا يضيف البوت إلا مالكه",
  "This Bot is already in the Group": "هذا البوت في المجموعة من قبل",
  "This Bot is banned from the Group": "هذا البوت محظور من المجموعة",
  "This Bot isn't in the Group": "ليس هذا البوت في المجموعة",
  "You can't use this Bot here": "لا يمكنك استخدام هذا البوت هنا",
  // The Group itself
  "You can't make Groups on this server": "لا يمكنك إنشاء مجموعات على هذا الخادم",
  "A Group made with people has at most 50": "تبدأ المجموعة بخمسين شخصًا على الأكثر. أضف الباقين بعد إنشائها.",
  "Group photos need a bucket (S3_*)": "لا يحفظ هذا الخادم الصور. اطلب المساعدة ممن يديره.",
  "Only the owner can delete this Group": "لا يحذف المجموعة إلا مالكها",
  "A workspace's Group can't be deleted": "لا يمكن حذف مجموعة مساحة العمل",
  "Only people in this workspace can be in its Groups": "لا يدخل مجموعات الشركة إلا من هو في الشركة",
  "Only the company's admins can do this": "هذا لمشرفي الشركة فقط",
  "Everyone in the company is in this Group": "كل من في الشركة في هذه المجموعة",
  "Only the owner can transfer ownership": "لا يسلّم المجموعة إلا مالكها",
  "You already own this Group": "أنت مالك هذه المجموعة من قبل",
  // Connections
  "A Connection's kind can't change": "لا يمكن تغيير نوع الاتصال",
  "Set the address replies go out from": "اكتب العنوان الذي تخرج منه الردود",
  "Paste the bot token from @BotFather": "الصق رمز البوت من \u2066@BotFather\u2069",
  "Only a Telegram Connection takes a token": "الرمز لاتصال تيليجرام فقط",
  "Only a webhook or email Connection has a key in its address": "المفتاح في العنوان لاتصال الويب هوك أو البريد فقط",
  "Only a Thread's first message has an owner": "لا مسؤول إلا عن أول رسالة في السلسلة",
  "Only an admin can set who handles this Thread": "لا يحدّد المسؤول عن هذه السلسلة إلا مشرف",
  "An outside person can't own a Thread": "لا يمكن لشخص من الخارج أن يكون مسؤولًا عن سلسلة",
  "The owner must be a member here": "يجب أن يكون المسؤول عضوًا هنا",
}

type Say = (found: string) => string
const flagWords = (flag: string) => {
  const key = `perm.flag.${flag}` as keyof typeof clientEn
  const words = tClient(key)
  return words === key ? flag : words
}
/** Those with a name or a number in them. */
const WITH: ReadonlyArray<readonly [RegExp, { readonly en?: Say; readonly ar: Say }]> = [
  [
    /^You need the (\w+) permission to do this$/,
    {
      en: (flag) => `You need this permission: ${flagWords(flag)}`,
      ar: (flag) => `تحتاج إلى هذه الصلاحية: ${flagWords(flag)}`,
    },
  ],
  [/^#(.+) already exists$/, { ar: (name) => `في المجموعة غرفة باسم \u2068${name}\u2069. اختر اسمًا آخر.` }],
  [/^A Group has at most (\d+) roles$/, { ar: (n) => `أقصى عدد للأدوار في المجموعة: ${n}` }],
  [/^A Group has at most (\d+) Connections$/, { ar: (n) => `أقصى عدد للاتصالات في المجموعة: ${n}` }],
  [/^A photo is at most (\d+) KB$/, { ar: (n) => `أقصى حجم للصورة: ${n} كيلوبايت` }],
  [/^The photo is not a (\S+) image$/, { ar: () => "تعذّرت قراءة الصورة. جرّب صورة أخرى." }],
  [/^Telegram: (.+)$/s, { ar: (why) => `تيليجرام: \u2068${why}\u2069` }],
]

/** These words of the server in the app's language; null when they have none here. */
export const groupRefusal = (message: string): string | null => {
  for (const [is, say] of WITH) {
    const found = is.exec(message)
    if (found) return locale() === "ar" ? say.ar(found[1]!) : (say.en?.(found[1]!) ?? message)
  }
  if (!Object.hasOwn(AR, message)) return null
  return locale() === "ar" ? AR[message]! : message
}

/** The things "Not found" names on a Group's pages. */
const THINGS: Readonly<Record<string, string>> = {
  group: "المجموعة",
  room: "الغرفة",
  section: "القسم",
  role: "الدور",
  member: "العضو",
  person: "الشخص",
  ban: "الحظر",
  invite: "الدعوة",
  bot: "البوت",
  connection: "الاتصال",
  message: "الرسالة",
  photo: "الصورة",
  automation: "المهمة",
}
export const thingWords = (what: string): string =>
  locale() === "ar" && Object.hasOwn(THINGS, what) ? THINGS[what]! : what
