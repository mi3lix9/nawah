import { roleHex } from "@nawah/client"
import type { Role } from "@nawah/contracts"
import { nameColor } from "@nawah/ui/theme"

/** A role's color as CSS for text (readable on both schemes), or the muted ink for the default. */
export const roleInk = (role: Pick<Role, "color">) => {
  const hex = roleHex(role.color)
  return hex ? nameColor(hex) : "var(--muted)"
}

export const RoleDot = ({ role, size = 14 }: { role: Pick<Role, "color">; size?: number }) => (
  <span
    aria-hidden="true"
    className="mx-1 inline-block shrink-0 rounded-pill"
    style={{ width: size, height: size, background: roleHex(role.color) ?? "var(--control)" }}
  />
)
