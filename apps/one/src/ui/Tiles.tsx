import { cn } from "./cn.ts"
import { Menu, type MenuItem } from "./Menu.tsx"
import { Icon, type IconName } from "./Icon.tsx"
import { press } from "./press.ts"

export interface Tile {
  readonly icon: IconName
  readonly label: string
  readonly onClick: () => void
  /** It asks first: its choices, and `onPick` in place of `onClick`. */
  readonly menu?: { readonly items: ReadonlyArray<MenuItem>; readonly onPick: (value: string) => void }
  /** The one thing people come here for. */
  readonly main?: boolean
}

/** Up to four things to do with who or what a page is about, side by side: an icon over its word. */
export const Tiles = ({ tiles }: { tiles: ReadonlyArray<Tile> }) =>
  tiles.length === 0 ? null : (
    <div className="flex gap-2">
      {tiles.map((x) => {
        const button = (
          <button
            key={x.label}
            type="button"
            {...(x.menu ? {} : { onClick: x.onClick })}
            className={cn(
              "flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-control px-1 text-center text-label font-semibold",
              press,
              x.main ? "bg-accent text-accent-ink" : "bg-bubble text-accent-text",
            )}
          >
            <Icon name={x.icon} size={22} />
            <span className="max-w-full wrap-anywhere">{x.label}</span>
          </button>
        )
        return x.menu ? (
          <Menu key={x.label} label={x.label} items={x.menu.items} onPick={x.menu.onPick} trigger={button} />
        ) : (
          button
        )
      })}
    </div>
  )
