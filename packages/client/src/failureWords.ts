// The server's known failures (contracts `FAILURES`) in the app's language. A failure without a code, or with one from a
// newer server, keeps the server's own words.
import { type FailureCode, FAILURES } from "@nawah/contracts"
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
}
export const failureAr = ar
const tFailure = makeT(FAILURES, ar)

export const failureWords = (e: { readonly message: string; readonly code?: string | undefined }): string =>
  e.code !== undefined && Object.hasOwn(FAILURES, e.code) ? tFailure(e.code as FailureCode) : e.message
