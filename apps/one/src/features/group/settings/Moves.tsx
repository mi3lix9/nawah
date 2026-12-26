import { t } from "../../../i18n.ts"
import { IconButton } from "../../../ui/index.ts"

/** Up and Down beside a row, for everything with an order. */
export const Moves = ({ name, up, down }: { name: string; up: (() => void) | null; down: (() => void) | null }) => (
  <span className="flex shrink-0">
    <IconButton label={t("gs.moveUp", { name })} icon="arrowUp" disabled={up === null} onClick={() => up?.()} />
    <IconButton label={t("gs.moveDown", { name })} icon="arrowDown" disabled={down === null} onClick={() => down?.()} />
  </span>
)
