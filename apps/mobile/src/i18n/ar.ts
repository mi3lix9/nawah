import type { Translation } from "@nawah/ui/i18n"
import type { mobileEn } from "./en.ts"

/** Modern Standard Arabic, with SPEC §2 words: محادثة، مجموعة، غرفة، قسم، سلسلة، بوت، موافقة، الوارد، خادم، حساب. */
export const mobileAr: Translation<typeof mobileEn> = {
  "title.room": "غرفة",
  "title.message": "رسالة",
  "title.join": "انضمام",
  "title.accounts": "الحسابات",
  "title.server": "الخادم",

  "common.mentionsYouLower": "يذكرك",
  "common.unreadLower": "غير مقروءة",
  "badge.bot": "بوت",

  "home.new": "محادثة أو مجموعة أو بوت جديد",
  "home.unreadRooms": {
    zero: "لا غرف غير مقروءة",
    one: "غرفة واحدة غير مقروءة",
    two: "غرفتان غير مقروءتين",
    few: "{count} غرف غير مقروءة",
    many: "{count} غرفة غير مقروءة",
    other: "{count} غرفة غير مقروءة",
  },

  "inbox.item": "{name} {action}: {preview}",
  "inbox.itemUnread": "{name} {action}: {preview}، غير مقروء",

  "me.accountsLabel": "الحسابات. مسجّل الدخول باسم {name}",
  "me.accounts": "الحسابات",
  "me.switch": "تبديل",
  "me.computerLine": "T3 {version} · {state}",
  "me.runThis": "شغّل هذا على الحاسوب وT3 يعمل. يعمل الرمز مرة واحدة حتى {time}.",
  "me.botLine": "{state} · يعمل على: {machine} · {project}",

  "accounts.add": "إضافة حساب",
  "server.change": "تغيير الخادم",
  "server.sub": "سجّل الدخول إلى خادم Nawah آخر.",
  "server.address": "عنوان الخادم",
  "server.checking": "جارٍ التحقق…",
  "server.use": "استخدام هذا الخادم",
  "server.useDefault": "استخدام الخادم الافتراضي",
  "auth.server": "الخادم",
  "auth.customServer": "خادم مخصّص",
  "auth.endedFor": "{account}: انتهت جلستك. سجّل الدخول مجددًا.",

  "new.groupHint": "المجموعة مكان للحديث. تبدأ بغرفة واحدة، وتضيف الغرف والأقسام كلما كبرت.",
  "new.createGroupWith": {
    zero: "إنشاء المجموعة",
    one: "إنشاء المجموعة مع شخص واحد",
    two: "إنشاء المجموعة مع شخصين",
    few: "إنشاء المجموعة مع {count} أشخاص",
    many: "إنشاء المجموعة مع {count} شخصًا",
    other: "إنشاء المجموعة مع {count} شخص",
  },
  "new.namePlaceholder": "أطلس",

  "join.switchTo": "التبديل إلى {account}",
  "join.signInTo": "تسجيل الدخول إلى {host}",
  "join.otherServer": "هذه الدعوة للخادم {host}",
  "join.perServer": "الحسابات خاصة بكل خادم. استخدم حسابك هناك للانضمام.",
  "join.meta": {
    zero: "لا أعضاء · تنتهي الدعوة في {date}",
    one: "عضو واحد · تنتهي الدعوة في {date}",
    two: "عضوان · تنتهي الدعوة في {date}",
    few: "{count} أعضاء · تنتهي الدعوة في {date}",
    many: "{count} عضوًا · تنتهي الدعوة في {date}",
    other: "{count} عضو · تنتهي الدعوة في {date}",
  },

  "botSettings.deleteTitle": "حذف {name}؟",
  "botSettings.thisBot": "هذا البوت",
  "botSettings.deleteBody": "تُحذف معه محادثته وعضوياته في المجموعات.",

  "invite.aGroup": "مجموعة",
  "invite.copyLink": "نسخ الرابط",
  "invite.copyCode": "نسخ الرمز",
  "invite.share": "مشاركة",
  "invite.message": "انضم إلى {name} على Nawah: {url}\nرمز الدعوة: {code}",
  "settings.tooBig": "هذه الصورة كبيرة جدًا حتى بحجم 512 بكسل.",
  "settings.members": "الأعضاء",
  "settings.membersCount": "الأعضاء · {count}",

  "thread.tooLong": "اسم السلسلة 120 حرفًا على الأكثر",
  "header.botLine": "{made} · يعمل على: {machine} · {project}",
  "header.threadMenu": "قائمة السلسلة",
  "header.renameHint": "إعادة تسمية هذه السلسلة",
  "composer.fullEditor": "فتح المحرر الكامل",
  "composer.message": "رسالة",
  "format.strike": "يتوسطه خط",
  "format.bullet": "قائمة نقطية",
  "format.numbered": "قائمة مرقّمة",
  "body.newMessages": "رسائل جديدة",
  "message.byAt": "{name}، {time}",
  "message.hint": "اضغط مطولًا لعرض الإجراءات",
  "message.thinking": "يفكّر ▍",
  "message.approval": "موافقة: {title}، {time}",
}
