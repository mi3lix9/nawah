// Picking a Bot's character: the ready-made ones, then its color. New Bot and Bot settings › General use it.
import { AVATAR_COLORS, BOT_AVATARS, type BotAvatar } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { cn, useRadios } from "../../../ui/index.ts"
import { focusRing } from "../settings/parts.tsx"
import { Character } from "./Character.tsx"
import { behind } from "./draw.ts"

/** One to start from, so a new Bot has a face of its own. */
export const anyAvatar = (): BotAvatar => BOT_AVATARS[Math.floor(Math.random() * BOT_AVATARS.length)]!

const sameShape = (a: BotAvatar, b: BotAvatar) => a.definition.body.path === b.definition.body.path

export const AvatarPicker = ({ value, pick }: { value: BotAvatar | null; pick: (avatar: BotAvatar) => void }) => {
  // One it drew itself, or from a newer app, comes first.
  const own = value && !BOT_AVATARS.some((a) => sameShape(a, value)) ? [value] : []
  const shapes: ReadonlyArray<BotAvatar> = [...own, ...BOT_AVATARS]
  const at = value ? shapes.findIndex((a) => sameShape(a, value)) : -1
  const shape = useRadios(
    shapes.map((_, i) => String(i)),
    at < 0 ? null : String(at),
    (i) => pick(shapes[Number(i)]!),
  )
  const color = useRadios([...AVATAR_COLORS], value?.color ?? null, (c) => value && pick({ ...value, color: c }))
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--rule)] p-3">
      <div role="radiogroup" aria-label={t("ava.shape")} className="flex flex-wrap gap-1.5">
        {shapes.map((a, i) => (
          <button
            key={a.definition.body.path}
            {...shape(i)}
            aria-label={a.definition.name}
            data-shape={a.definition.id}
            className={cn(
              "flex h-12 w-12 items-center justify-center rounded-xl border transition-colors",
              focusRing,
              i === at
                ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
                : "border-transparent hover:bg-[var(--hover)]",
            )}
          >
            <span
              className="flex h-10 w-10 items-center justify-center rounded-full"
              style={{ background: behind((i === at ? value! : a).color) }}
            >
              <Character avatar={i === at ? value! : a} size={34} state={null} follow={false} />
            </span>
          </button>
        ))}
      </div>
      {value ? (
        <div role="radiogroup" aria-label={t("ava.color")} className="flex flex-wrap gap-1 max-md:gap-0">
          {AVATAR_COLORS.map((c, i) => (
            <button
              key={c}
              {...color(i)}
              aria-label={t(`ava.color.${c}`)}
              data-color={c}
              className={cn("flex h-9 w-9 items-center justify-center rounded-full max-md:h-11 max-md:w-11", focusRing)}
            >
              <span
                className="h-6 w-6 rounded-full border border-[var(--rule-strong)]"
                style={{
                  background: c,
                  boxShadow: c === value.color ? "0 0 0 2px var(--bg), 0 0 0 4px var(--accent)" : undefined,
                }}
              />
            </button>
          ))}
        </div>
      ) : null}
      <p className="text-[12.5px] text-[var(--muted)]">{t("ava.askIt")}</p>
    </div>
  )
}
