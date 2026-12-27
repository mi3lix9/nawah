// The chats pinned in All chats: their order, and which ones. Picking them is a step of the same sheet.
import { homeRowKey, homeRowRef, homeRowTitle, isPinned, moveItem, pinsOf } from "@nawah/client"
import { chatRefKey, MAX_PINNED, sameChat } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, IconButton, Note, Row, RowGroup, Sheet } from "../../ui/index.ts"
import { Moves, useOffline } from "../settings/pieces.tsx"
import { useFolderActions } from "./actions.ts"
import { ChatAvatar } from "./parts.tsx"

export const PinnedSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { store } = useSessionState()
  const act = useFolderActions()
  const offline = useOffline()
  const [picking, setPicking] = useState(false)
  const close = () => {
    setPicking(false)
    onClose()
  }
  const pins = pinsOf(store, null)
  const shown = pins.flatMap((ref) => {
    const row = store.home.find((r) => sameChat(homeRowRef(r), ref))
    return row ? [{ ref, row, name: homeRowTitle(row) }] : []
  })
  const full = pins.length >= MAX_PINNED
  const title = t(picking ? "folders.pinOne" : "folders.pinnedAll")
  return (
    <Sheet
      open={open}
      onCancel={close}
      label={title}
      title={title}
      sizeKey={`${picking}:${pins.length}`}
      className="md:max-w-120"
      {...(picking ? { onBack: () => setPicking(false) } : {})}
      {...(picking
        ? {
            foot: (
              <Button variant="main" wide onClick={() => setPicking(false)}>
                {t("folders.done")}
              </Button>
            ),
          }
        : {})}
    >
      <div className="flex flex-col gap-3 px-2 pb-3">
        <p className="m-0 px-3 text-sub text-ink-2">
          {picking ? t("folders.pinsUpTo", { max: MAX_PINNED }) : t("folders.pinnedAllText")}
        </p>
        {offline ? <Note>{t("con.offlineTitle")}</Note> : null}
        {picking ? (
          <RowGroup className="bg-field">
            {store.home.map((row) => {
              const ref = homeRowRef(row)
              const on = isPinned(store, null, ref)
              return (
                <Row
                  key={homeRowKey(row)}
                  lead={<ChatAvatar row={row} size={36} />}
                  label={<bdi>{homeRowTitle(row)}</bdi>}
                  disabled={offline || (full && !on)}
                  check={on}
                  onToggle={(next) => void act.pin(null, ref, next)}
                />
              )
            })}
          </RowGroup>
        ) : (
          <RowGroup className="bg-field">
            {shown.map(({ ref, row, name }, i) => (
              <Row
                key={chatRefKey(ref)}
                lead={<ChatAvatar row={row} size={36} />}
                label={<bdi>{name}</bdi>}
                {...(offline
                  ? {}
                  : {
                      end: (
                        <>
                          {shown.length > 1 ? (
                            <Moves
                              name={name}
                              index={i}
                              count={shown.length}
                              onMove={(to) =>
                                void act.reorderPins(
                                  null,
                                  moveItem(shown, i, to).map((p) => p.ref),
                                )
                              }
                            />
                          ) : null}
                          <IconButton
                            label={t("folders.remove", { name })}
                            icon="close"
                            onClick={() => void act.pin(null, ref, false)}
                          />
                        </>
                      ),
                    })}
              />
            ))}
            {full || offline ? null : (
              <Row icon="plus" tone="accent" label={t("folders.pinOne")} onClick={() => setPicking(true)} />
            )}
          </RowGroup>
        )}
      </div>
    </Sheet>
  )
}
