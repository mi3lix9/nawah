// Words the web app shows. @nawah/ui and @nawah/client translate their own; user content, handles and commands stay as they are.
import { clientAr, clientEn } from "@nawah/client"
import { makeT, type Translation } from "@nawah/ui"

export const webEn = {
  // shell
  starting: "Starting Nawah…",
  main: "Main",
  newWhat: "New Chat, Group or Bot",
  withUnread: "{label}, {count} unread",
  resizeList: "Resize the chat list",
  groupRooms: "{name} rooms",
  // toasts and failures
  thisComputer: "this computer",
  badImage: "That image can't be used. Try a JPEG or PNG.",
  copyFailed: "Couldn't copy. Select the text instead.",
  // reply to a message
  replyingToMessage: "Replying to a message",
  showMessageFrom: "Show the message from {name}",
  // emoji panel
  emoji: "Emoji",
  emojiCategories: "Emoji categories",
  // conversation
  room: "room",
  moreActions: "More actions",
  thinking: "Thinking",
  strike: "Strike",
  bullets: "Bullets",
  numbers: "Numbers",
  sendEnter: "Send (Enter)",
  sendCmdEnter: "Send (⌘Enter)",
  cmdEnterToSend: "⌘Enter to send",
  expandEditor: "Expand editor",
  collapseEditor: "Collapse editor",
  formatting: "Formatting",
  writeMessage: "Write a message",
  conversation: "Conversation",
  pickChat: "Pick a chat, a Group or a Bot.",
  // thread
  resizeThread: "Resize the thread",
  closeTask: "Close task",
  closeThread: "Close thread",
  rootMessage: "Root message",
  repliesList: "Replies",
  // bot
  runsOn: "Runs on: {machine} · {project}",
  approvalLabel: "Approval: {what}, {time}",
  fromBot: "from {name}",
  stepsList: "Steps",
  // inbox
  inboxItem: "{who} {what}: {preview}",
  unreadSuffix: ", unread",
  // join
  joinGroup: "Join a Group",
  inviteMeta: "{members} · invite expires {date}",
  // group menu and sheets
  photo: "Photo",
  groupPhoto: "{name} photo",
  membersTitle: "Members",
  dialog: "Dialog",
  invite: "Invite",
  leave: "Leave",
  onlineCount: { one: "{count} online", other: "{count} online" },
  myPhoto: "My photo",
  // new
  groupAbout: "A Group is for a few people or a whole team. It starts with one room; add rooms as it grows.",
  peopleOptional: "People (optional)",
  // me
  codeWorksOnce: "The code works once, until {time}.",
  connectT3: "Connect this T3",
  insideT3: "You're inside T3 desktop. Run this in a terminal on this machine, and your T3 projects can become Bots.",
  getCommand: "Get the command",
  runThis: "Run this on the computer, with T3 running.",
  botSettingsOf: "{name} settings",
} as const

export const webAr: Translation<typeof webEn> = {
  starting: "جارٍ تشغيل Nawah…",
  main: "التنقل الرئيسي",
  newWhat: "محادثة أو مجموعة أو بوت جديد",
  withUnread: "{label}، {count} غير مقروءة",
  resizeList: "تغيير عرض قائمة المحادثات",
  groupRooms: "غرف {name}",
  thisComputer: "هذا الحاسوب",
  badImage: "لا يمكن استخدام هذه الصورة. جرّب JPEG أو PNG.",
  copyFailed: "تعذّر النسخ. حدّد النص بدلًا من ذلك.",
  replyingToMessage: "ردّ على رسالة",
  showMessageFrom: "عرض رسالة {name}",
  emoji: "الرموز التعبيرية",
  emojiCategories: "فئات الرموز التعبيرية",
  room: "غرفة",
  moreActions: "إجراءات أخرى",
  thinking: "يفكّر",
  strike: "يتوسطه خط",
  bullets: "قائمة نقطية",
  numbers: "قائمة مرقّمة",
  sendEnter: "إرسال (Enter)",
  sendCmdEnter: "إرسال (⌘Enter)",
  cmdEnterToSend: "⌘Enter للإرسال",
  expandEditor: "توسيع المحرر",
  collapseEditor: "تصغير المحرر",
  formatting: "التنسيق",
  writeMessage: "اكتب رسالة",
  conversation: "المحادثة",
  pickChat: "اختر محادثة أو مجموعة أو بوتًا.",
  resizeThread: "تغيير عرض السلسلة",
  closeTask: "إغلاق المهمة",
  closeThread: "إغلاق السلسلة",
  rootMessage: "الرسالة الأصلية",
  repliesList: "الردود",
  runsOn: "يعمل على: {machine} · {project}",
  approvalLabel: "موافقة: {what}، {time}",
  fromBot: "من {name}",
  stepsList: "الخطوات",
  inboxItem: "{who} {what}: {preview}",
  unreadSuffix: "، غير مقروء",
  joinGroup: "الانضمام إلى مجموعة",
  inviteMeta: "{members} · تنتهي الدعوة في {date}",
  photo: "الصورة",
  groupPhoto: "صورة {name}",
  membersTitle: "الأعضاء",
  dialog: "نافذة",
  invite: "دعوة",
  leave: "مغادرة",
  onlineCount: {
    zero: "لا أحد متصل",
    one: "متصل واحد",
    two: "متصلان",
    few: "{count} متصلين",
    many: "{count} متصلًا",
    other: "{count} متصل",
  },
  myPhoto: "صورتي",
  groupAbout: "المجموعة لعدد من الأشخاص أو لفريق كامل. تبدأ بغرفة واحدة، وتضيف غرفًا كلما كبرت.",
  peopleOptional: "الأشخاص (اختياري)",
  codeWorksOnce: "يعمل الرمز مرة واحدة، حتى {time}.",
  connectT3: "اربط T3 هذا",
  insideT3: "أنت داخل تطبيق T3 لسطح المكتب. شغّل هذا في طرفية على هذا الجهاز، لتصبح مشاريع T3 لديك بوتات.",
  getCommand: "احصل على الأمر",
  runThis: "شغّل هذا على الحاسوب وT3 يعمل.",
  botSettingsOf: "إعدادات {name}",
}

/** Wraps outside text (a name, a Bot's summary) in Unicode isolates so its direction can't reorder the sentence around it. */
export const iso = (s: string) => `\u2068${s}\u2069`

/** The web's own words and the ones shared with the phone app. */
export const allEn = { ...clientEn, ...webEn }
export const allAr = { ...clientAr, ...webAr }
export const t = makeT(allEn, allAr)
