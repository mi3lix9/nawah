// "Which pack?": my packs and the Group packs I manage, several at once, and New pack, which asks only for a name.
import { editablePacks, packHasSticker, stickerLibrary } from "@nawah/client"
import { MAX_PACK_STICKERS, PACK_NAME_MAX, type Sticker, type StickerPack } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Field, Icon, Row, RowGroup } from "../../ui/index.ts"
import { useStickerActions } from "./actions.ts"
import { StickerPicture } from "./Sticker.tsx"

/** A pack's first sticker, or an icon while it has none. */
export const PackIcon = ({ pack, size = 44 }: { pack: Pick<StickerPack, "stickers">; size?: number }) => (
  <span
    aria-hidden="true"
    className="flex shrink-0 items-center justify-center rounded-control text-muted"
    style={{ width: size, height: size }}
  >
    {pack.stickers[0] ? (
      <StickerPicture sticker={pack.stickers[0]} size={size - 4} />
    ) : (
      <Icon name="sticker" size={Math.round(size * 0.5)} />
    )}
  </span>
)

export const countWords = (n: number) => t("stickers.count", { count: n })

export const usePackPicker = ({
  adding,
  busy,
  onAdd,
}: {
  /** The sticker being copied: packs that already have it say so. Null for one being made. */
  adding: Sticker | null
  busy: boolean
  onAdd: (packIds: ReadonlyArray<string>) => void
}): { readonly body: ReactNode; readonly foot: ReactNode } => {
  const { store } = useSessionState()
  const act = useStickerActions()
  const packs = editablePacks(stickerLibrary(store))
  const [ticked, setTicked] = useState<ReadonlyArray<string>>([])
  const [name, setName] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  // With no pack yet, naming the first is all there is to do.
  const naming = name ?? (packs.length === 0 ? "" : null)
  const create = () => {
    if (!naming?.trim() || creating) return
    setCreating(true)
    void act.createPack(naming, null).then((p) => {
      setCreating(false)
      if (!p) return
      setName(null)
      setTicked((l) => [...l, p.id])
    })
  }
  return {
    body: (
      <div className="flex flex-col gap-3 px-2 pb-2">
        <RowGroup className="bg-field">
          {packs.map((p) => {
            const has = adding !== null && packHasSticker(p, adding)
            const full = p.stickers.length >= MAX_PACK_STICKERS
            return (
              <Row
                key={p.id}
                lead={<PackIcon pack={p} />}
                label={<bdi>{p.name}</bdi>}
                sub={[
                  p.owner._tag === "Group" ? iso(p.owner.name) : null,
                  has ? t("stickers.alreadyIn") : full ? t("stickers.packFull") : countWords(p.stickers.length),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                check={has || ticked.includes(p.id)}
                disabled={has || full}
                onToggle={(on) => setTicked((l) => (on ? [...l, p.id] : l.filter((x) => x !== p.id)))}
              />
            )
          })}
          {naming === null ? (
            <Row icon="plus" tone="accent" label={t("stick.newPack")} onClick={() => setName("")} />
          ) : null}
        </RowGroup>
        {naming === null ? null : (
          <div className="px-2">
            <Field
              label={t("stickers.packName")}
              maxLength={PACK_NAME_MAX}
              autoFocus
              value={naming}
              onChange={setName}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return
                e.preventDefault()
                create()
              }}
              end={
                <Button busy={creating} disabled={naming.trim() === ""} onClick={create}>
                  {t("stickers.create")}
                </Button>
              }
            />
          </div>
        )}
      </div>
    ),
    foot: (
      <Button variant="main" wide busy={busy} disabled={ticked.length === 0} onClick={() => onAdd(ticked)}>
        {busy ? t("stickers.working") : t("common.add")}
      </Button>
    ),
  }
}
