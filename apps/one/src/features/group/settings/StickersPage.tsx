import { type GroupView, stickerLibrary } from "@nawah/client"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, Empty, Icon, Row, RowGroup } from "../../../ui/index.ts"
import { countWords, PackIcon } from "../../stickers/PackPicker.tsx"
import { Lead, Page } from "./Page.tsx"

/** Group settings › Stickers: the Group's own packs. */
export const StickersPage = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const groupId = view.group.id
  const packs = stickerLibrary(store).groupPacks.filter((p) => p.owner._tag === "Group" && p.owner.groupId === groupId)
  const make = (
    <Button
      variant="main"
      className="text-choice max-[359px]:px-3"
      onClick={() => openSheet({ _tag: "NewStickerPack", groupId })}
    >
      <Icon name="plus" size={18} />
      {t("gs.newPack")}
    </Button>
  )
  return (
    <Page title={t("gs.stickers")} end={packs.length > 0 ? make : null}>
      {packs.length === 0 ? (
        <Empty icon="smile" title={t("gs.noPacks")} text={t("gs.stickersLead")} action={make} />
      ) : (
        <>
          <Lead>{t("gs.stickersLead")}</Lead>
          <RowGroup>
            {packs.map((p) => (
              <Row
                key={p.id}
                lead={<PackIcon pack={p} />}
                label={<bdi>{p.name}</bdi>}
                sub={countWords(p.stickers.length)}
                onClick={() => openSheet({ _tag: "EditStickerPack", packId: p.id, groupId })}
              />
            ))}
          </RowGroup>
        </>
      )}
    </Page>
  )
}
