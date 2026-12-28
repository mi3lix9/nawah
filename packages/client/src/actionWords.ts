// What a call of one of Nawah's own tools will do, for the Approval card, in the app's language: a sentence with the
// real names, the text as it was written, and every argument that changes what happens. Names and texts are other
// people's words: they come as separate pieces, so the card shows them as plain text with what hides in them.
import {
  type ActionName,
  type Approval,
  type ApprovalAction,
  isNawahTool,
  NAWAH_STEP,
  type NawahTool,
  type Permission,
  PERMISSIONS,
} from "@nawah/contracts"
import { formatNumber, locale, makeT, type Translation } from "@nawah/ui/i18n"
import { durationWords, momentWords, triggerWords, weekdayShort } from "./agentWords.ts"
import { tClient } from "./messages.ts"
import { linePieces } from "./templateText.ts"

const en = {
  // What a tool does, on its own: a step's line, and the title when nothing can be read from the call.
  "tool.nawah_context": "Look at where it is",
  "tool.home_list": "See all its chats and Groups",
  "tool.people_search": "Search for people",
  "tool.conversations_get": "See a Chat or Room and who is in it",
  "tool.messages_list": "Read messages",
  "tool.messages_search": "Search messages",
  "tool.messages_send": "Send a message",
  "tool.messages_edit": "Change its message",
  "tool.messages_delete": "Delete a message",
  "tool.messages_react": "React to a message",
  "tool.pin_message": "Pin a message",
  "tool.unpin_message": "Unpin a message",
  "tool.polls_vote": "Vote in a poll",
  "tool.polls_close": "Close its poll",
  "tool.todos_mark": "Mark an item of a to-do list",
  "tool.threads_list": "Read a Thread",
  "tool.threads_inConversation": "See the Threads of a Chat or Room",
  "tool.threads_rename": "Rename a Thread",
  "tool.threads_setTags": "Change a Post's tags",
  "tool.threads_close": "Close a Thread",
  "tool.threads_reopen": "Reopen a Thread",
  "tool.groups_get": "See a Group",
  "tool.groups_members": "See a Group's members",
  "tool.groups_update": "Rename a Group",
  "tool.groups_createSection": "Add a Section",
  "tool.groups_updateSection": "Rename a Section",
  "tool.groups_createRoom": "Add a room",
  "tool.groups_updateRoom": "Change a room",
  "tool.groups_createInvite": "Make an invite link",
  "tool.groups_removeMember": "Remove a member",
  "tool.groups_ban": "Ban a member",
  "tool.groups_unban": "Lift a ban",
  "tool.roles_list": "See a Group's roles",
  "tool.roles_assign": "Give a role",
  "tool.roles_unassign": "Take a role away",
  "tool.bots_roster": "See which Bots it can ask",
  "tool.bots_ask": "Ask another Bot",
  "tool.automations_list": "See its automations",
  "tool.automations_create": "Make an automation",
  "tool.automations_cancel": "Cancel its automation",
  "tool.wake_done": "Finish its run",
  "tool.notes_read": "Read its notes",
  "tool.notes_write": "Write its notes",
  "tool.avatar_set": "Change its avatar",
  "tool.approvals_request": "Ask you for approval",
  "tool.media_upload": "Upload a file",
  // Titles.
  "act.asks": "{bot} wants to do this in Nawah",
  "act.home_list": "See the names and last messages of all its chats and Groups",
  "act.automations_list": "See all its automations, with their instructions",
  "act.conversations_get": "See {place} and who is in it",
  "act.messages_list": "Read messages in {place}",
  "act.messages_search": "Search messages in {place}",
  "act.threads_list": "Read a Thread in {place}",
  "act.threads_inConversation": "See the Threads of {place}",
  "act.groups_get": "See {group}: its rooms and members",
  "act.groups_members": "See the members of {group}",
  "act.roles_list": "See the roles of {group}",
  "act.messages_send": "Post in {place}",
  "act.messages_send.thread": "Post in a Thread in {place}",
  "act.messages_edit": "Change its message in {place}",
  "act.messages_delete": "Delete a message by {author} in {place}",
  "act.messages_react": "React with {emoji} to a message by {author} in {place}",
  "act.messages_react.off": "Take back its {emoji} from a message by {author} in {place}",
  "act.pin_message": "Pin a message by {author} for everyone in {place}",
  "act.unpin_message": "Unpin a message by {author} for everyone in {place}",
  "act.polls_vote": "Vote in a poll by {author} in {place}",
  "act.polls_vote.none": "Take back its vote in a poll by {author} in {place}",
  "act.polls_close": "Close a poll by {author} in {place} for good",
  "act.todos_mark": "Mark {item} as done in {place}",
  "act.todos_mark.off": "Mark {item} as not done in {place}",
  "act.threads_rename": "Rename a Thread in {place} to {title}",
  "act.threads_rename.none": "Take away the name of a Thread in {place}",
  "act.threads_setTags": "Change the tags of a Post in {place}",
  "act.threads_close": "Close a Thread in {place}",
  "act.threads_reopen": "Reopen a Thread in {place}",
  "act.groups_update": "Rename {group} to {name}",
  "act.groups_createSection": "Add the Section {name} to {group}",
  "act.groups_updateSection": "Rename the Section {section} to {name}",
  "act.groups_createRoom": "Add the room {name} to {group}",
  "act.groups_updateRoom": "Change the room {place}",
  "act.groups_updateRoom.name": "Rename {place} to {name}",
  "act.groups_createInvite": "Make an invite link to {group}",
  "act.groups_removeMember": "Remove {person} from {group}",
  "act.groups_ban": "Ban {person} from {group}",
  "act.groups_unban": "Lift the ban of {person} from {group}",
  "act.roles_assign": "Give {person} the role {role} in {group}",
  "act.roles_unassign": "Take the role {role} from {person} in {group}",
  "act.automations_create": "Make the automation {name}",
  "act.automations_cancel": "Cancel its automation {name}",
  "act.notes_write": "Write its notes for {group}",
  "act.notes_write.chat": "Write its notes for its Bot Chat",
  "act.media_upload": "Upload a file from the computer to Nawah",
  "act.other": "Use the tool {tool}",
  // What an id names.
  "name.room": "{name}, {group}",
  "name.botChat": "your Bot Chat",
  "name.chat": "the chat with {name}",
  "name.gone.place": "a Chat or Room you can't see, or that doesn't exist",
  "name.gone.group": "a Group you can't see, or that doesn't exist",
  "name.gone.person": "someone you can't see, or who doesn't exist",
  "name.gone.role": "a role you can't see, or that doesn't exist",
  "name.gone.section": "a Section you can't see, or that doesn't exist",
  "name.gone.message": "A message you can't see, or that doesn't exist",
  "name.gone.author": "someone unknown",
  "name.gone.other": "Unknown",
  // Facts.
  "fact.message": "The message",
  "fact.before": "Now it says",
  "fact.thread": "The Thread",
  "fact.replyTo": "In reply to",
  "fact.alsoInRoom": "Also shown in the room",
  "fact.yes": "Yes",
  "fact.no": "No",
  "fact.visibility": "Who sees it",
  "fact.internal": "Only members: an internal note",
  "fact.all": "Everyone there, and the outside person if it is in their Thread",
  "fact.post": "The Post's title",
  "fact.tags": "Tags",
  "fact.topic": "Topic",
  "fact.link": "Link preview",
  "fact.none": "None",
  "fact.attached": "Attached",
  "fact.location": "Location",
  "fact.contact": "Contact",
  "fact.poll": "Poll",
  "fact.pollMultiple": "several choices",
  "fact.pollAnonymous": "anonymous",
  "fact.pollNamed": "everyone sees who voted",
  "fact.todo": "To-do list",
  "fact.todoOthers": "others can mark items",
  "fact.stickers": "Stickers",
  "fact.votes": "Its vote",
  "fact.notify": "Tells the members",
  "fact.section": "Section",
  "fact.icon": "Icon",
  "fact.kind": "Kind of room",
  "fact.kind.chat": "Chat",
  "fact.kind.announcements": "Announcements",
  "fact.kind.forum": "Forum",
  "fact.private": "Only for",
  "fact.privateNobody": "only administrators",
  "fact.lasts": "Works for",
  "fact.days": { one: "{count} day", other: "{count} days" },
  "fact.uses": "Uses",
  "fact.unlimited": "No limit",
  "fact.reason": "Reason",
  "fact.permissions": "The role lets them",
  "fact.query": "Searches for",
  "fact.closedThreads": "Closed ones",
  "fact.when": "When",
  "fact.posts": "Posts in",
  "fact.zone": "Time zone",
  "fact.hours": "Only between",
  "fact.memory": "Remembers its earlier runs",
  "fact.quiet": "Says nothing when there is nothing new",
  "fact.file": "File",
  "text.message": "It will say",
  "text.notes": "The notes, in place of all it has there now",
  "text.prompt": "What it will do",
} as const
const ar: Translation<typeof en> = {
  "tool.nawah_context": "معرفة مكانه",
  "tool.home_list": "رؤية كل محادثاته ومجموعاته",
  "tool.people_search": "البحث عن أشخاص",
  "tool.conversations_get": "رؤية محادثة أو غرفة ومن فيها",
  "tool.messages_list": "قراءة رسائل",
  "tool.messages_search": "البحث في الرسائل",
  "tool.messages_send": "إرسال رسالة",
  "tool.messages_edit": "تعديل رسالته",
  "tool.messages_delete": "حذف رسالة",
  "tool.messages_react": "التفاعل مع رسالة",
  "tool.pin_message": "تثبيت رسالة",
  "tool.unpin_message": "إلغاء تثبيت رسالة",
  "tool.polls_vote": "التصويت في استطلاع",
  "tool.polls_close": "إغلاق استطلاعه",
  "tool.todos_mark": "تعليم بند في قائمة مهام",
  "tool.threads_list": "قراءة سلسلة",
  "tool.threads_inConversation": "رؤية سلاسل محادثة أو غرفة",
  "tool.threads_rename": "تغيير اسم سلسلة",
  "tool.threads_setTags": "تغيير وسوم منشور",
  "tool.threads_close": "إغلاق سلسلة",
  "tool.threads_reopen": "إعادة فتح سلسلة",
  "tool.groups_get": "رؤية مجموعة",
  "tool.groups_members": "رؤية أعضاء مجموعة",
  "tool.groups_update": "تغيير اسم مجموعة",
  "tool.groups_createSection": "إضافة قسم",
  "tool.groups_updateSection": "تغيير اسم قسم",
  "tool.groups_createRoom": "إضافة غرفة",
  "tool.groups_updateRoom": "تعديل غرفة",
  "tool.groups_createInvite": "إنشاء رابط دعوة",
  "tool.groups_removeMember": "إزالة عضو",
  "tool.groups_ban": "حظر عضو",
  "tool.groups_unban": "رفع حظر",
  "tool.roles_list": "رؤية أدوار مجموعة",
  "tool.roles_assign": "منح دور",
  "tool.roles_unassign": "سحب دور",
  "tool.bots_roster": "رؤية البوتات التي يمكنه سؤالها",
  "tool.bots_ask": "سؤال بوت آخر",
  "tool.automations_list": "رؤية مهامه التلقائية",
  "tool.automations_create": "إنشاء مهمة تلقائية",
  "tool.automations_cancel": "إلغاء مهمته التلقائية",
  "tool.wake_done": "إنهاء مهمته",
  "tool.notes_read": "قراءة ملاحظاته",
  "tool.notes_write": "كتابة ملاحظاته",
  "tool.avatar_set": "تغيير صورته الرمزية",
  "tool.approvals_request": "طلب موافقتك",
  "tool.media_upload": "رفع ملف",
  "act.asks": "{bot} يريد أن يفعل هذا في Nawah",
  "act.home_list": "رؤية أسماء كل محادثاته ومجموعاته وآخر رسائلها",
  "act.automations_list": "رؤية كل مهامه التلقائية وتعليماتها",
  "act.conversations_get": "رؤية {place} ومن فيها",
  "act.messages_list": "قراءة الرسائل في {place}",
  "act.messages_search": "البحث في رسائل {place}",
  "act.threads_list": "قراءة سلسلة في {place}",
  "act.threads_inConversation": "رؤية سلاسل {place}",
  "act.groups_get": "رؤية {group}: غرفها وأعضائها",
  "act.groups_members": "رؤية أعضاء {group}",
  "act.roles_list": "رؤية أدوار {group}",
  "act.messages_send": "النشر في {place}",
  "act.messages_send.thread": "النشر في سلسلة في {place}",
  "act.messages_edit": "تعديل رسالته في {place}",
  "act.messages_delete": "حذف رسالة كتبها {author} في {place}",
  "act.messages_react": "التفاعل بـ {emoji} مع رسالة كتبها {author} في {place}",
  "act.messages_react.off": "سحب تفاعله {emoji} من رسالة كتبها {author} في {place}",
  "act.pin_message": "تثبيت رسالة كتبها {author} للجميع في {place}",
  "act.unpin_message": "إلغاء تثبيت رسالة كتبها {author} للجميع في {place}",
  "act.polls_vote": "التصويت في استطلاع أنشأه {author} في {place}",
  "act.polls_vote.none": "سحب صوته من استطلاع أنشأه {author} في {place}",
  "act.polls_close": "إغلاق استطلاع أنشأه {author} في {place} نهائيًا",
  "act.todos_mark": "تعليم {item} كمنجز في {place}",
  "act.todos_mark.off": "تعليم {item} كغير منجز في {place}",
  "act.threads_rename": "تغيير اسم سلسلة في {place} إلى {title}",
  "act.threads_rename.none": "إزالة اسم سلسلة في {place}",
  "act.threads_setTags": "تغيير وسوم منشور في {place}",
  "act.threads_close": "إغلاق سلسلة في {place}",
  "act.threads_reopen": "إعادة فتح سلسلة في {place}",
  "act.groups_update": "تغيير اسم {group} إلى {name}",
  "act.groups_createSection": "إضافة القسم {name} إلى {group}",
  "act.groups_updateSection": "تغيير اسم القسم {section} إلى {name}",
  "act.groups_createRoom": "إضافة الغرفة {name} إلى {group}",
  "act.groups_updateRoom": "تعديل الغرفة {place}",
  "act.groups_updateRoom.name": "تغيير اسم {place} إلى {name}",
  "act.groups_createInvite": "إنشاء رابط دعوة إلى {group}",
  "act.groups_removeMember": "إزالة {person} من {group}",
  "act.groups_ban": "حظر {person} من {group}",
  "act.groups_unban": "رفع حظر {person} من {group}",
  "act.roles_assign": "منح {person} دور {role} في {group}",
  "act.roles_unassign": "سحب دور {role} من {person} في {group}",
  "act.automations_create": "إنشاء المهمة التلقائية {name}",
  "act.automations_cancel": "إلغاء مهمته التلقائية {name}",
  "act.notes_write": "كتابة ملاحظاته عن {group}",
  "act.notes_write.chat": "كتابة ملاحظاته عن محادثته معك",
  "act.media_upload": "رفع ملف من الحاسوب إلى Nawah",
  "act.other": "استخدام الأداة {tool}",
  "name.room": "{name}، {group}",
  "name.botChat": "محادثتك مع البوت",
  "name.chat": "المحادثة مع {name}",
  "name.gone.place": "محادثة أو غرفة لا يمكنك رؤيتها أو غير موجودة",
  "name.gone.group": "مجموعة لا يمكنك رؤيتها أو غير موجودة",
  "name.gone.person": "شخص لا يمكنك رؤيته أو غير موجود",
  "name.gone.role": "دور لا يمكنك رؤيته أو غير موجود",
  "name.gone.section": "قسم لا يمكنك رؤيته أو غير موجود",
  "name.gone.message": "رسالة لا يمكنك رؤيتها أو غير موجودة",
  "name.gone.author": "شخص غير معروف",
  "name.gone.other": "غير معروف",
  "fact.message": "الرسالة",
  "fact.before": "نصها الآن",
  "fact.thread": "السلسلة",
  "fact.replyTo": "ردًا على",
  "fact.alsoInRoom": "تظهر أيضًا في الغرفة",
  "fact.yes": "نعم",
  "fact.no": "لا",
  "fact.visibility": "من يراها",
  "fact.internal": "الأعضاء فقط: ملاحظة داخلية",
  "fact.all": "كل من هناك، والشخص من الخارج إن كانت في سلسلته",
  "fact.post": "عنوان المنشور",
  "fact.tags": "الوسوم",
  "fact.topic": "الموضوع",
  "fact.link": "معاينة الرابط",
  "fact.none": "بلا",
  "fact.attached": "المرفقات",
  "fact.location": "الموقع",
  "fact.contact": "جهة اتصال",
  "fact.poll": "استطلاع",
  "fact.pollMultiple": "عدة خيارات",
  "fact.pollAnonymous": "مجهول المصوتين",
  "fact.pollNamed": "يرى الجميع من صوّت",
  "fact.todo": "قائمة مهام",
  "fact.todoOthers": "يمكن لغيره تعليم البنود",
  "fact.stickers": "الملصقات",
  "fact.votes": "صوته",
  "fact.notify": "ينبّه الأعضاء",
  "fact.section": "القسم",
  "fact.icon": "الأيقونة",
  "fact.kind": "نوع الغرفة",
  "fact.kind.chat": "محادثة",
  "fact.kind.announcements": "إعلانات",
  "fact.kind.forum": "منتدى",
  "fact.private": "فقط لـ",
  "fact.privateNobody": "المديرين فقط",
  "fact.lasts": "يعمل لمدة",
  "fact.days": {
    zero: "{count} يوم",
    one: "يوم واحد",
    two: "يومين",
    few: "{count} أيام",
    many: "{count} يومًا",
    other: "{count} يوم",
  },
  "fact.uses": "مرات الاستخدام",
  "fact.unlimited": "بلا حد",
  "fact.reason": "السبب",
  "fact.permissions": "يتيح لهم الدور",
  "fact.query": "يبحث عن",
  "fact.closedThreads": "المغلقة",
  "fact.when": "متى",
  "fact.posts": "ينشر في",
  "fact.zone": "المنطقة الزمنية",
  "fact.hours": "فقط بين",
  "fact.memory": "يتذكر مراته السابقة",
  "fact.quiet": "لا يقول شيئًا إن لم يجد جديدًا",
  "fact.file": "الملف",
  "text.message": "سيقول",
  "text.notes": "الملاحظات، بدل كل ما لديه هناك الآن",
  "text.prompt": "ما سيفعله",
}
export const actionEn: typeof en = en
export const actionAr = ar
const tAction = makeT(en, ar)
type Key = keyof typeof en

/** A piece of a sentence: our words, or someone's (a name, an emoji), to be shown apart from them. */
export type Phrase = ReadonlyArray<string | { readonly theirs: string }>

export interface ActionFact {
  readonly label: string
  /** `code`: an id, a path or an argument we have no words for: left to right, letter by letter. */
  readonly value: Phrase | { readonly text: string } | { readonly code: string }
}

export interface ShownAction {
  readonly title: Phrase
  /** What will be written, whole, exactly as it was sent. */
  readonly text: { readonly label: string; readonly body: string } | null
  readonly facts: ReadonlyArray<ActionFact>
}

const theirs = (s: string): Phrase => [{ theirs: s }]

/** A sentence with phrases in its holes. */
const phrase = (key: Key, holes: Record<string, Phrase> = {}): Phrase => {
  const names = Object.keys(holes)
  // Marks nobody can write: a private character around a number.
  const words = tAction(key, Object.fromEntries(names.map((n, i) => [n, `\uE000${i}\uE001`])))
  return words
    .split(/\uE000(\d+)\uE001/)
    .flatMap((part, i): Phrase => (i % 2 === 1 ? holes[names[Number(part)]!]! : part === "" ? [] : [part]))
}

/** The same in one line of text, for a label or a banner; what hides in a name is written out. */
export const phraseText = (p: Phrase): string =>
  p
    .map((part) =>
      typeof part === "string"
        ? part
        : `\u2068${linePieces(part.theirs.replace(/\s*\n\s*/g, " "))
            .map((x) => (typeof x === "string" ? x : `[${x.hidden}]`))
            .join("")}\u2069`,
    )
    .join("")

type Fields = Readonly<Record<string, unknown>>
const isFields = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v)

/**
 * Reads the arguments one by one and remembers which: whatever no words were found for is shown as it is, so nothing that
 * runs is left out.
 */
class Reader {
  private readonly left: Map<string, unknown>
  readonly facts: Array<ActionFact> = []
  constructor(
    fields: Fields,
    private readonly names: ApprovalAction["names"],
  ) {
    this.left = new Map(Object.entries(fields))
  }
  private take<A>(key: string, fits: (v: unknown) => v is A): A | null {
    const v = this.left.get(key)
    if (!fits(v)) return null
    this.left.delete(key)
    return v
  }
  str = (key: string) => this.take(key, (v): v is string => typeof v === "string")
  bool = (key: string) => this.take(key, (v): v is boolean => typeof v === "boolean")
  num = (key: string) => this.take(key, (v): v is number => typeof v === "number" && Number.isFinite(v))
  fields = (key: string) => this.take(key, isFields)
  strs = (key: string) =>
    this.take(key, (v): v is ReadonlyArray<string> => Array.isArray(v) && v.every((x) => typeof x === "string"))
  list = (key: string) =>
    this.take(key, (v): v is ReadonlyArray<Fields> => Array.isArray(v) && v.every((x) => isFields(x)))
  has = (key: string) => this.left.has(key)
  /** It changes nothing about what happens. */
  skip = (...keys: ReadonlyArray<string>) => {
    for (const k of keys) this.left.delete(k)
  }
  isNull = (key: string) => {
    if (this.left.get(key) !== null) return false
    this.left.delete(key)
    return true
  }
  name = (id: string): ActionName | null => (Object.hasOwn(this.names, id) ? (this.names[id] ?? null) : null)
  fact = (label: Key, value: ActionFact["value"]) => void this.facts.push({ label: tAction(label), value })
  words = (label: Key, value: Key) => this.fact(label, [tAction(value)])
  yes = (label: Key, on: boolean) => this.words(label, on ? "fact.yes" : "fact.no")
  /** An id with a name, or the plain word that it has none beside the id itself. */
  named = (id: string | null, gone: Key, shown: (n: ActionName) => Phrase = (n) => theirs(n.name)): Phrase => {
    const n = id === null ? null : this.name(id)
    if (n) return shown(n)
    if (id !== null) this.facts.push({ label: tAction(gone), value: { code: id } })
    return [tAction(gone)]
  }
  place = (id: string | null) => this.named(id, "name.gone.place", placeName)
  group = () => this.named(this.str("groupId"), "name.gone.group")
  person = () =>
    this.named(this.str("memberId"), "name.gone.person", (n) =>
      n.inside === undefined ? theirs(n.name) : [{ theirs: n.name }, " (", { theirs: n.inside }, ")"],
    )
  /** The message an id names: who wrote it, where it is, and its words as a fact. */
  message = (key: string, label: Key = "fact.message", by = false) => {
    const id = this.str(key)
    const m = id === null ? null : this.name(id)
    const place = id === null ? null : this.name(`@in:${id}`)
    if (m) this.fact(label, { text: by && m.name !== "" ? `${m.name}: ${m.text ?? ""}` : (m.text ?? "") })
    else if (id !== null) this.fact("name.gone.message", { code: id })
    return {
      author: m ? (m.name === "" ? [tAction("name.gone.author")] : theirs(m.name)) : [tAction("name.gone.author")],
      place: place ? placeName(place) : [tAction("name.gone.place")],
    } satisfies Record<string, Phrase>
  }
  thread = (key: string) => {
    const id = this.str(key)
    const title = id === null ? null : this.name(`@title:${id}`)
    const place = id === null ? null : this.name(`@in:${id}`)
    const m = id === null ? null : this.name(id)
    if (title) this.fact("fact.thread", theirs(title.name))
    else if (m) this.fact("fact.thread", { text: m.text ?? "" })
    else if (id !== null) this.fact("name.gone.message", { code: id })
    return place ? placeName(place) : [tAction("name.gone.place")]
  }
  listed = (label: Key, ids: ReadonlyArray<string>) =>
    this.fact(
      label,
      ids.length === 0
        ? [tAction("fact.none")]
        : ids.flatMap((id, i): Phrase => {
            const n = this.name(id)
            return [...(i > 0 ? [comma()] : []), n ? { theirs: n.name } : `${tAction("name.gone.other")} (${id})`]
          }),
    )
  /** What is left goes last, as it came. */
  rest = () => {
    for (const [key, value] of this.left)
      if (value !== undefined) this.facts.push({ label: key, value: { code: json(value) } })
    return this.facts
  }
}

const json = (v: unknown) => (typeof v === "string" ? v : (JSON.stringify(v, null, 2) ?? String(v)))
const comma = () => (locale() === "ar" ? "، " : ", ")

const placeName = (n: ActionName): Phrase => {
  if (n.kind === "bot-chat") return [tAction("name.botChat")]
  if (n.kind === "room") return phrase("name.room", { name: theirs(`#${n.name}`), group: theirs(n.inside ?? "") })
  return n.kind === "chat" ? phrase("name.chat", { name: theirs(n.name) }) : theirs(n.name)
}

const content = (r: Reader) => {
  if (r.isNull("content")) return
  const c = r.fields("content")
  if (!c) return
  const inner = new Reader(c, {})
  const tag = inner.str("_tag")
  const body = (key: string) => (isFields(c[key]) ? c[key] : null)
  const items = Array.isArray(c["items"]) ? c["items"].filter(isFields) : []
  const text = (v: unknown) => (typeof v === "string" ? v : json(v))
  if (tag === "media" && items.length > 0)
    for (const i of items) {
      const file = typeof i["mediaId"] === "string" ? r.name(i["mediaId"]) : null
      r.fact("fact.attached", file ? theirs(file.name) : { code: json(i["url"] ?? i["mediaId"] ?? i) })
    }
  else if (tag === "poll" && body("poll")) {
    const p = body("poll")!
    const options = Array.isArray(p["options"]) ? p["options"].filter(isFields).map((o) => `• ${text(o["text"])}`) : []
    r.fact("fact.poll", { text: [text(p["question"]), ...options].join("\n") })
    const how = [
      ...(p["multiple"] === true ? [tAction("fact.pollMultiple")] : []),
      tAction(p["anonymous"] === true ? "fact.pollAnonymous" : "fact.pollNamed"),
    ]
    r.fact("fact.poll", [how.join(comma())])
  } else if (tag === "todo" && body("todo")) {
    const list = body("todo")!
    const lines = Array.isArray(list["items"]) ? list["items"].filter(isFields).map((o) => `• ${text(o["text"])}`) : []
    r.fact("fact.todo", { text: [text(list["title"]), ...lines].join("\n") })
    if (list["othersCanMark"] === true) r.words("fact.todo", "fact.todoOthers")
  } else if (tag === "location" || tag === "contact")
    // Every part of it: a number, an address, a point on the map.
    r.fact(tag === "location" ? "fact.location" : "fact.contact", { code: json(c[tag]) })
  else r.fact("fact.attached", { code: json(c) })
}

const stickers = (r: Reader) => {
  const spans = r.list("stickers")
  if (spans) r.fact("fact.stickers", [spans.length === 0 ? tAction("fact.none") : formatNumber(spans.length)])
}

type Told = { readonly title: Phrase; readonly text?: ShownAction["text"] }
const written = (label: Key, body: string | null) => (body === null ? null : { label: tAction(label), body })

/** The words of each tool; the type insists on new ones. */
const TOLD: Record<NawahTool, (r: Reader) => Told> = {
  // These never ask; their words are here for a server that decides otherwise.
  nawah_context: () => ({ title: [tAction("tool.nawah_context")] }),
  people_search: () => ({ title: [tAction("tool.people_search")] }),
  bots_roster: () => ({ title: [tAction("tool.bots_roster")] }),
  bots_ask: () => ({ title: [tAction("tool.bots_ask")] }),
  wake_done: () => ({ title: [tAction("tool.wake_done")] }),
  notes_read: () => ({ title: [tAction("tool.notes_read")] }),
  approvals_request: () => ({ title: [tAction("tool.approvals_request")] }),
  avatar_set: () => ({ title: [tAction("tool.avatar_set")] }),

  home_list: () => ({ title: phrase("act.home_list") }),
  automations_list: () => ({ title: phrase("act.automations_list") }),
  conversations_get: (r) => ({ title: phrase("act.conversations_get", { place: r.place(r.str("conversationId")) }) }),
  messages_list: (r) => {
    r.skip("beforeSeq", "limit")
    return { title: phrase("act.messages_list", { place: r.place(r.str("conversationId")) }) }
  },
  messages_search: (r) => {
    r.skip("limit")
    const query = r.str("query")
    if (query !== null) r.fact("fact.query", { text: query })
    return { title: phrase("act.messages_search", { place: r.place(r.str("conversationId")) }) }
  },
  threads_list: (r) => {
    r.skip("beforeSeq", "limit")
    return { title: phrase("act.threads_list", { place: r.thread("rootMessageId") }) }
  },
  threads_inConversation: (r) => {
    r.skip("before", "limit", "subscribed")
    const closed = r.bool("closed")
    if (closed !== null) r.yes("fact.closedThreads", closed)
    return { title: phrase("act.threads_inConversation", { place: r.place(r.str("conversationId")) }) }
  },
  groups_get: (r) => ({ title: phrase("act.groups_get", { group: r.group() }) }),
  groups_members: (r) => ({ title: phrase("act.groups_members", { group: r.group() }) }),
  roles_list: (r) => ({ title: phrase("act.roles_list", { group: r.group() }) }),

  messages_send: (r) => {
    // The key of a resend: it changes nothing that is written.
    r.skip("clientId")
    const place = r.place(r.str("conversationId"))
    const body = r.str("body")
    const threaded = !r.isNull("threadRootId") && r.has("threadRootId")
    if (threaded) r.thread("threadRootId")
    if (!r.isNull("replyToId") && r.has("replyToId")) r.message("replyToId", "fact.replyTo", true)
    const also = r.bool("alsoSentToRoom")
    if (also) r.yes("fact.alsoInRoom", true)
    const visibility = r.str("visibility")
    if (visibility === "internal") r.words("fact.visibility", "fact.internal")
    else if (visibility === "all") r.words("fact.visibility", "fact.all")
    else if (visibility !== null) r.fact("fact.visibility", { code: visibility })
    const post = r.isNull("post") ? null : r.fields("post")
    if (post) {
      const { title, tagIds, ...more } = post
      r.fact("fact.post", typeof title === "string" ? { text: title } : { code: json(title) })
      if (Array.isArray(tagIds) && tagIds.every((x) => typeof x === "string")) r.listed("fact.tags", tagIds)
      else if (tagIds !== undefined) r.fact("fact.tags", { code: json(tagIds) })
      if (Object.keys(more).length > 0) r.fact("fact.post", { code: json(more) })
    }
    const topic = r.isNull("topicId") ? null : r.str("topicId")
    if (topic !== null) r.listed("fact.topic", [topic])
    if (r.isNull("linkPreview")) r.words("fact.link", "fact.none")
    const link = r.fields("linkPreview")
    if (link) r.fact("fact.link", { code: json(link["url"] ?? link) })
    content(r)
    stickers(r)
    return {
      title: phrase(threaded ? "act.messages_send.thread" : "act.messages_send", { place }),
      text: body === "" ? null : written("text.message", body),
    }
  },
  messages_edit: (r) => {
    const { place } = r.message("messageId", "fact.before")
    const body = r.str("body")
    stickers(r)
    return { title: phrase("act.messages_edit", { place }), text: written("text.message", body) }
  },
  messages_delete: (r) => ({ title: phrase("act.messages_delete", r.message("messageId")) }),
  messages_react: (r) => {
    const emoji = theirs(r.str("emoji") ?? "?")
    const on = r.bool("on")
    r.isNull("stickerId")
    return {
      title: phrase(on === false ? "act.messages_react.off" : "act.messages_react", {
        emoji,
        ...r.message("messageId"),
      }),
    }
  },
  pin_message: (r) => {
    r.yes("fact.notify", r.bool("notify") ?? false)
    return { title: phrase("act.pin_message", r.message("messageId")) }
  },
  unpin_message: (r) => ({ title: phrase("act.unpin_message", r.message("messageId")) }),
  polls_vote: (r) => {
    const said = r.message("messageId")
    const picked = r.strs("optionIds")
    if (picked && picked.length > 0) r.listed("fact.votes", picked)
    return { title: phrase(picked?.length === 0 ? "act.polls_vote.none" : "act.polls_vote", said) }
  },
  polls_close: (r) => ({ title: phrase("act.polls_close", r.message("messageId")) }),
  todos_mark: (r) => {
    const { place } = r.message("messageId")
    const item = r.named(r.str("itemId"), "name.gone.other")
    return { title: phrase(r.bool("done") === false ? "act.todos_mark.off" : "act.todos_mark", { item, place }) }
  },
  threads_rename: (r) => {
    const place = r.thread("rootMessageId")
    if (r.isNull("title")) return { title: phrase("act.threads_rename.none", { place }) }
    return { title: phrase("act.threads_rename", { place, title: theirs(r.str("title") ?? "?") }) }
  },
  threads_setTags: (r) => {
    const place = r.thread("rootMessageId")
    const tags = r.strs("tagIds")
    if (tags) r.listed("fact.tags", tags)
    return { title: phrase("act.threads_setTags", { place }) }
  },
  threads_close: (r) => ({ title: phrase("act.threads_close", { place: r.thread("rootMessageId") }) }),
  threads_reopen: (r) => ({ title: phrase("act.threads_reopen", { place: r.thread("rootMessageId") }) }),

  groups_update: (r) => ({
    title: phrase("act.groups_update", { group: r.group(), name: theirs(r.str("name") ?? "?") }),
  }),
  groups_createSection: (r) => ({
    title: phrase("act.groups_createSection", { group: r.group(), name: theirs(r.str("name") ?? "?") }),
  }),
  groups_updateSection: (r) => ({
    title: phrase("act.groups_updateSection", {
      section: r.named(r.str("sectionId"), "name.gone.section", (n) => [
        { theirs: n.name },
        comma(),
        { theirs: n.inside ?? "" },
      ]),
      name: theirs(r.str("name") ?? "?"),
    }),
  }),
  groups_createRoom: (r) => {
    const title = phrase("act.groups_createRoom", { group: r.group(), name: theirs(`#${r.str("name") ?? "?"}`) })
    const kind = r.str("kind")
    if (kind === "announcements" || kind === "forum" || kind === "chat") r.words("fact.kind", `fact.kind.${kind}`)
    else if (kind !== null) r.fact("fact.kind", { code: kind })
    if (!r.isNull("sectionId") && r.has("sectionId"))
      r.fact("fact.section", r.named(r.str("sectionId"), "name.gone.section"))
    const topic = r.isNull("topic") ? null : r.str("topic")
    if (topic !== null) r.fact("fact.topic", { text: topic })
    const icon = r.isNull("icon") ? null : r.str("icon")
    if (icon !== null) r.fact("fact.icon", theirs(icon))
    const only = r.isNull("private") ? null : r.fields("private")
    if (only) {
      const ids = [only["roleIds"], only["memberIds"]].flatMap((v) => (Array.isArray(v) ? v.map(String) : []))
      if (ids.length === 0) r.words("fact.private", "fact.privateNobody")
      else r.listed("fact.private", ids)
    }
    return { title }
  },
  groups_updateRoom: (r) => {
    const id = r.str("roomId")
    const old = id === null ? null : r.name(id)
    const place = r.place(id)
    const name = r.str("name")
    if (r.isNull("topic")) r.words("fact.topic", "fact.none")
    const topic = r.str("topic")
    if (topic !== null) r.fact("fact.topic", { text: topic })
    if (r.isNull("icon")) r.words("fact.icon", "fact.none")
    const icon = r.str("icon")
    if (icon !== null) r.fact("fact.icon", theirs(icon))
    const tags = r.list("tags")
    if (tags)
      r.fact(
        "fact.tags",
        tags.length === 0
          ? [tAction("fact.none")]
          : tags.flatMap((x, i): Phrase => [...(i > 0 ? [comma()] : []), { theirs: json(x["name"]) }]),
      )
    return {
      title:
        name !== null && name !== old?.name
          ? phrase("act.groups_updateRoom.name", { place, name: theirs(`#${name}`) })
          : phrase("act.groups_updateRoom", { place }),
    }
  },
  groups_createInvite: (r) => {
    const title = phrase("act.groups_createInvite", { group: r.group() })
    const ms = r.num("expiresInMs")
    if (ms !== null)
      r.fact("fact.lasts", [
        ms % 86_400_000 === 0
          ? tAction("fact.days", { count: ms / 86_400_000 })
          : durationWords(Math.max(1, Math.round(ms / 60_000))),
      ])
    if (r.isNull("maxUses")) r.words("fact.uses", "fact.unlimited")
    const uses = r.num("maxUses")
    if (uses !== null) r.fact("fact.uses", [formatNumber(uses)])
    return { title }
  },
  groups_removeMember: (r) => ({ title: phrase("act.groups_removeMember", { person: r.person(), group: r.group() }) }),
  groups_ban: (r) => {
    const title = phrase("act.groups_ban", { person: r.person(), group: r.group() })
    const reason = r.isNull("reason") ? null : r.str("reason")
    if (reason !== null) r.fact("fact.reason", { text: reason })
    return { title }
  },
  groups_unban: (r) => ({ title: phrase("act.groups_unban", { person: r.person(), group: r.group() }) }),
  roles_assign: (r) => ({ title: phrase("act.roles_assign", role(r)) }),
  roles_unassign: (r) => ({ title: phrase("act.roles_unassign", role(r)) }),

  automations_create: (r) => {
    const name = theirs(r.str("name") ?? "?")
    const when = r.fields("when")
    if (when) r.fact("fact.when", whenWords(when))
    const target = r.str("target")
    const place = r.name(target === "here" ? "@place" : "@target")
    r.fact(
      "fact.posts",
      target === "bot-chat" || place?.kind === "bot-chat"
        ? [tAction("name.botChat")]
        : target !== null && target !== "here"
          ? { code: target }
          : place
            ? placeName(place)
            : [tAction("name.gone.place")],
    )
    r.fact("fact.zone", { code: r.str("timeZone") ?? r.name("@zone")?.name ?? "UTC" })
    const hours = r.isNull("activeHours") ? null : r.fields("activeHours")
    if (hours) r.fact("fact.hours", hoursWords(hours))
    const thread = r.str("thread")
    if (thread === "continue" || thread === "fresh") r.yes("fact.memory", thread === "continue")
    else if (thread !== null) r.fact("fact.memory", { code: thread })
    const quiet = r.bool("skipIfNothingNew")
    if (quiet) r.yes("fact.quiet", true)
    return { title: phrase("act.automations_create", { name }), text: written("text.prompt", r.str("prompt")) }
  },
  automations_cancel: (r) => {
    const id = r.str("id")
    const prompt = id === null ? undefined : r.name(id)?.text
    if (prompt !== undefined) r.fact("text.prompt", { text: prompt })
    return { title: phrase("act.automations_cancel", { name: r.named(id, "name.gone.other") }) }
  },
  notes_write: (r) => {
    const whose = r.name("@notes")
    return {
      title:
        whose?.kind === "bot-chat"
          ? phrase("act.notes_write.chat")
          : phrase("act.notes_write", { group: whose ? theirs(whose.name) : [tAction("name.gone.group")] }),
      text: written("text.notes", r.str("notes")),
    }
  },
  media_upload: (r) => {
    const path = r.str("path")
    if (path !== null) r.fact("fact.file", { code: path })
    return { title: phrase("act.media_upload") }
  },
}

const role = (r: Reader) => {
  const [person, group, id] = [r.person(), r.group(), r.str("roleId")]
  const flags = id === null ? undefined : r.name(id)?.permissions
  if (flags)
    r.fact("fact.permissions", [
      flags.length === 0
        ? tAction("fact.none")
        : flags
            .map((f) =>
              (PERMISSIONS as ReadonlyArray<string>).includes(f) ? tClient(`perm.flag.${f as Permission}`) : f,
            )
            .join(comma()),
    ])
  return { person, group, role: r.named(id, "name.gone.role") }
}

const isDays = (v: unknown): v is ReadonlyArray<number> =>
  Array.isArray(v) && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)

/** "Sun Mon · 09:00–18:00". */
const hoursWords = (w: Fields): ActionFact["value"] =>
  isDays(w["days"]) && typeof w["start"] === "string" && typeof w["end"] === "string"
    ? [`${[...w["days"]].sort().map(weekdayShort).join(" ")} · \u2066${w["start"]}–${w["end"]}\u2069`]
    : { code: json(w) }

const whenWords = (when: Fields): ActionFact["value"] => {
  const days = when["days"]
  const [time, minutes, at] = [when["time"], when["minutes"], when["at"]]
  switch (when["_tag"]) {
    case "once":
      if (typeof at === "number") return [momentWords(at)]
      break
    case "weekly":
      if (typeof time === "string" && /^\d\d:\d\d$/.test(time) && isDays(days))
        return [triggerWords({ _tag: "weekly", days: days as never, time: time as never })]
      break
    case "interval":
    case "check-in":
      if (typeof minutes === "number") return [triggerWords({ _tag: when["_tag"], minutes: minutes as never })]
  }
  return { code: json(when) }
}

/** What the card says of a call. A tool this app doesn't know shows its name and its arguments. */
export const actionWords = (action: ApprovalAction): ShownAction => {
  const { tool, input, names } = action
  if (!isNawahTool(tool) || !isFields(input))
    return {
      title: isNawahTool(tool) ? [tAction(`tool.${tool}`)] : phrase("act.other", { tool: theirs(tool) }),
      text: null,
      facts: isFields(input)
        ? new Reader(input, names).rest()
        : input === null || input === undefined
          ? []
          : [{ label: tAction("name.gone.other"), value: { code: json(input) } }],
    }
  const r = new Reader(input, names)
  const { title, text = null } = TOLD[tool](r)
  return { title, text, facts: r.rest() }
}

/** The card's own line: "Atlas wants to do this in Nawah". */
export const actionAsks = (bot: string): string => tAction("act.asks", { bot })

/** A step that called one of our tools: "Post a message". null: anything else, also a tool that only has such a name. */
export const toolStepWords = (kind: string | null, title: string): string | null => {
  if (kind !== "tool" || !title.startsWith(NAWAH_STEP)) return null
  const tool = title.slice(NAWAH_STEP.length)
  return isNawahTool(tool) ? tAction(`tool.${tool}`) : null
}

/** What an Approval asks in one line, for a banner or a screen reader; null when it isn't a call of our tools. */
export const actionLine = (a: Pick<Approval, "action">): string | null =>
  a.action === null ? null : phraseText(actionWords(a.action).title)
