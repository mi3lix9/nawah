import { t } from "../../i18n.ts"
import { cn } from "../../ui/index.ts"

/** What someone is in the Group, after their name. */
export const RoleTag = ({ role }: { role: "owner" | "admin" | "member" | undefined }) =>
  role ? (
    <span
      className={cn(
        "rounded-pill px-2 py-px text-tiny font-semibold",
        role === "member" ? "text-muted" : "bg-accent-soft text-accent-text",
      )}
    >
      {t(`role.${role}`)}
    </span>
  ) : null
