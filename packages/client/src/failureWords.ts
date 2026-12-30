// The server's known failures (contracts `FAILURES`) in the app's language. One without a code may be known by its
// text (groupRefusals.ts); otherwise, and with a code from a newer server, it keeps the server's own words.
import { type FailureCode, FAILURES } from "@nawah/contracts"
import { groupRefusal } from "./groupRefusals.ts"
import { makeT, type Translation } from "@nawah/ui/i18n"

const ar: Translation<typeof FAILURES> = {
  "computer-offline": "حاسوبك غير متصل",
  "computer-silent": "حاسوبك لم يردّ",
  "approval-closed": "أُجيب عن هذا الطلب من قبل أو انتهت مهلته",
  "approval-not-yours": "لا يجيب إلا من ينتظره هذا البوت",
  "approval-not-visible": "لا يرى طلبات البوت إلا من ينتظره",
  "approval-needs-answers": "هذا الطلب يحتاج إلى إجابات، لا إلى قرار",
  "approval-no-questions": "ليس في هذا الطلب أسئلة",
  "approval-exact-only": "لا يمكن السماح دائمًا إلا بهذا الطلب نفسه",
  "approval-once-only": "لم يرسل هذا الحاسوب الطلب كاملًا، فلا يمكن السماح به إلا مرة واحدة",
  "approval-not-taken": "لم يقبل T3 الإجابة",
  "bot-starting": "البوت ما زال يبدأ، حاول بعد لحظات",
  "bot-working-here": "البوت ما زال يعمل هنا، أوقفه أولًا",
  "bot-not-there": "لم يعد البوت في تلك المحادثة",
  "bot-cant-post": "لم يعد بإمكان البوت النشر هناك",
  "bot-not-yours": "هذا البوت ليس لك",
  "group-hidden": "مجموعته مخفية في مساحة العمل هذه",
  "automation-deleted": "حُذفت المهمة",
  "turn-not-yours": "هذا الطلب ليس لك",
  "chat-not-yours": "هذه المحادثة ليست لك",
  "rules-not-yours": "لا يرى قواعد البوت أو يغيّرها إلا مالكه",
  "chat-request-waiting": "لم يقبل محادثتك بعد",
  "chat-request-open": "اقبل المحادثة أولًا",
  "against-rules": "هذا يخالف قواعد الخادم. غيّره ثم حاول من جديد.",
  "filter-owner-only": "لا يغيّر كلمات الخادم وروابطه إلا مالكه",
  "filter-too-short": "اكتب كلمة من حرفين أو أكثر، أو رابطًا",
  "filter-full": "امتلأت القائمة. أزل كلمة أو رابطًا أولًا.",
  "bot-consent": "لم تُرسل: اسمح للبوت أولًا بأن يرسل ما تكتبه إلى شركة الذكاء الاصطناعي",
  "bot-consent-changed": "تغيّرت شركة الذكاء الاصطناعي في هذه الأثناء. راجعها من جديد",
  "agree-first": "قبل أن تنشر، وافق على شروط هذا الخادم وقواعد مجتمعه. إن لم تظهر لك فحدّث Nawah.",
  suspended: "حسابك موقوف، فيمكنك القراءة فقط. تجد السبب والمدة في الإعدادات.",
  "report-open": "أبلغت عن هذا من قبل. يصلك الرد في الوارد.",
  "report-limit": "أرسلت بلاغات كثيرة اليوم. حاول غدًا. وإن كان طفل في خطر فما زال بإمكانك الإبلاغ.",
  "reports-closed": "لا أحد يرد على البلاغات في هذا الخادم",
  "report-own": "لا يمكنك الإبلاغ عن نفسك أو عما يخصك",
  "report-not-yours": "لا يرى البلاغات إلا مالك الخادم ومن يثق بهم",
  "report-owner-only": "لا يفعل ذلك إلا مالك الخادم",
  "report-about-owner": "لا يرد على بلاغ يخص مالك الخادم إلا هو",
  "report-owner-safe": "لا يمكن إيقاف مالك الخادم أو حظره",
  "report-self": "لا يمكنك فعل ذلك بنفسك",
  "report-closed": "رد أحدهم على هذا من قبل",
  "report-gone": "لم يعد موجودًا",
  "report-wrong-action": "هذا لا يناسب ما أُبلغ عنه",
  "report-needs-reason": "اكتب سببًا. سيقرؤه الشخص.",
  "already-banned": "هذا الشخص محظور من قبل",
  "appeal-over": "لم يعد الاعتراض ممكنًا",
  "policies-changed": "تغيّرت شروط هذا الخادم. اقرأها مجددًا ثم وافق.",
}
export const failureAr = ar
/** This app asks before, so what the server says to an older one isn't true here. */
const en = {
  ...FAILURES,
  "bot-consent": "Not sent: allow the Bot first to send what you write to its AI company",
}
const tFailure = makeT(en, ar)

export const failureWords = (e: { readonly message: string; readonly code?: string | undefined }): string =>
  e.code !== undefined && Object.hasOwn(FAILURES, e.code)
    ? tFailure(e.code as FailureCode)
    : (groupRefusal(e.message) ?? e.message)
