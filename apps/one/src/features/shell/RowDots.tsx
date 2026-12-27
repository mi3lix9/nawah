// The menu button of a row, for a pointer over it and for the keyboard. A long list draws many: the menu itself is made
// when it is first opened.
import { useRef, useState } from "react"
import { t } from "../../i18n.ts"
import { IconButton, type MenuItem, type MenuTitle } from "../../ui/index.ts"
import { MenuSurface } from "../../ui/Menu.tsx"
import { dotsLook } from "./rowLook.ts"

export const RowDots = ({
  label,
  of,
  items,
  onPick,
  onOpen,
  title,
}: {
  title?: MenuTitle
  label: string
  /** Whose menu it is. */
  of: string
  /** Asked for when it opens. */
  items: () => ReadonlyArray<MenuItem>
  onPick: (value: string) => void
  onOpen?: () => void
}) => {
  const button = useRef<HTMLButtonElement | null>(null)
  const [menu, setMenu] = useState<{ readonly open: boolean; readonly byKey: boolean } | null>(null)
  return (
    <span className={dotsLook(menu?.open === true)}>
      <IconButton
        ref={button}
        label={t("list.menuOf", { name: of })}
        icon="more"
        aria-haspopup="menu"
        aria-expanded={menu?.open === true}
        onClick={(e: { detail: number }) => {
          if (menu?.open !== true) onOpen?.()
          setMenu({ open: menu?.open !== true, byKey: e.detail === 0 })
        }}
      />
      {menu ? (
        <MenuSurface
          label={label}
          title={title}
          items={items()}
          onPick={onPick}
          open={menu.open}
          onClose={() => setMenu({ ...menu, open: false })}
          onGone={() => setMenu(null)}
          anchor={button}
          align="end"
          byKey={menu.byKey}
        />
      ) : null}
    </span>
  )
}
