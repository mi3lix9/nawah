// Block and Unblock, asked first with the drawn confirm (web ConfirmBlock), then a toast.
import type { Session } from "../../bridge/session.ts"
import { confirm } from "../../components/confirm.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { t } from "../../i18n/index.ts"
import { block, unblock } from "./actions.ts"

export const askBlock = (session: Session, personId: string, name: string) =>
  confirm({
    title: t("blocked.blockName", { name }),
    body: t("blocked.blockBody", { name }),
    action: t("blocked.block"),
    onConfirm: () => void block(session, [personId]).then(() => toast(t("blocked.blocked", { name })), toastError),
  })

export const askUnblock = (session: Session, personId: string, name: string) =>
  confirm({
    title: t("blocked.unblockName", { name }),
    body: t("blocked.unblockBody", { name }),
    action: t("blocked.unblock"),
    danger: false,
    onConfirm: () => void unblock(session, personId).then(() => toast(t("blocked.unblocked", { name })), toastError),
  })
