// "Add to my pack": my packs and the Group packs I manage, several at once, and New pack, which asks only for a name.
import { editablePacks, packHasSticker, stickerLibrary } from "@nawah/client"
import { MAX_PACK_STICKERS, PACK_NAME_MAX, type Sticker, type StickerPack } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, Input } from "../../ui/index.ts"
import { useStickerActions } from "./actions.ts"
import { StickerPicture } from "./Sticker.tsx"

/** A pack's first sticker on a soft square, or an icon while it has none. */
export const PackIcon = ({ pack, size = 40 }: { pack: Pick<StickerPack, "stickers">; size?: number }) => (
  <span
    aria-hidden="true"
    className="flex shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)]"
    style={{ width: size, height: size }}
  >
    {pack.stickers[0] ? (
      <StickerPicture sticker={pack.stickers[0]} size={size - 8} />
    ) : (
      <Icon name="sticker" size={Math.round(size * 0.5)} />
    )}
  </span>
)

export const countWords = (n: number) => t("stickers.count", { count: n })

export const PackPicker = ({
  adding,
  busy,
  onAdd,
}: {
  /** The sticker being copied: packs that already have it say so. Null for one being made. */
  adding: Sticker | null
  busy: boolean
  onAdd: (packIds: ReadonlyArray<string>) => void
}) => {
  const { store } = useSessionState()
  const act = useStickerActions()
  const packs = editablePacks(stickerLibrary(store))
  const [ticked, setTicked] = useState<ReadonlyArray<string>>([])
  const [name, setName] = useState<string | null>(packs.length === 0 ? "" : null)
  const [creating, setCreating] = useState(false)
  const toggle = (id: string) => setTicked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))
  const create = () => {
    if (!name?.trim() || creating) return
    setCreating(true)
    void act.createPack(name, null).then((p) => {
      setCreating(false)
      if (!p) return
      setName(null)
      setTicked((l) => [...l, p.id])
    })
  }
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <ul className="-mx-2 flex max-h-[min(46vh,400px)] flex-col overflow-y-auto">
        {packs.map((p) => {
          const has = adding !== null && packHasSticker(p, adding)
          const full = p.stickers.length >= MAX_PACK_STICKERS
          const on = ticked.includes(p.id)
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on || has}
                disabled={has || full}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start text-sm transition-colors enabled:hover:bg-[var(--hover)] disabled:opacity-60 max-md:min-h-14 max-md:text-[16px]"
                onClick={() => toggle(p.id)}
              >
                <PackIcon pack={p} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span dir="auto" className="truncate font-medium">
                      {p.name}
                    </span>
                    {p.owner._tag === "Group" ? (
                      <span
                        dir="auto"
                        className="truncate rounded-full bg-[var(--accent-soft)] px-1.5 text-[11px] leading-[18px] font-medium text-[var(--accent)]"
                      >
                        {p.owner.name}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-xs text-[var(--muted)]">
                    {has ? t("stickers.alreadyIn") : full ? t("stickers.packFull") : countWords(p.stickers.length)}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                    on || has ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--rule-strong)]",
                  )}
                >
                  {on || has ? <Icon name="check" size={13} /> : null}
                </span>
              </button>
            </li>
          )
        })}
        <li>
          {name === null ? (
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start text-sm font-medium text-[var(--accent)] hover:bg-[var(--hover)] max-md:min-h-14 max-md:text-[16px]"
              onClick={() => setName("")}
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-soft)]">
                <Icon name="plus" size={18} />
              </span>
              {t("stickers.newPack")}
            </button>
          ) : (
            <form
              className="flex items-center gap-2 px-2 py-1.5"
              onSubmit={(e) => {
                e.preventDefault()
                create()
              }}
            >
              <Input
                aria-label={t("stickers.packName")}
                placeholder={t("stickers.packName")}
                maxLength={PACK_NAME_MAX}
                dir={name === "" ? undefined : "auto"}
                autoFocus
                className="h-10"
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
              />
              <Button type="submit" className="h-10" disabled={name.trim() === "" || creating}>
                {t("stickers.create")}
              </Button>
            </form>
          )}
        </li>
      </ul>
      <Button
        variant="primary"
        className="h-10 max-md:h-11"
        disabled={ticked.length === 0 || busy}
        onClick={() => onAdd(ticked)}
      >
        {busy ? t("stickers.working") : t("common.add")}
      </Button>
    </div>
  )
}
