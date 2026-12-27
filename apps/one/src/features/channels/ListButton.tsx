// The first button of a page's bar: Back with one pane, else the one that closes the list or brings it back.
import { back } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { IconButton } from "../../ui/index.ts"

export const ListButton = () => {
  const { single, listShown, toggleList } = useShell()
  return single ? (
    <IconButton label={t("common.back")} icon="back" className="text-ink" onClick={back} />
  ) : (
    <IconButton
      label={t(listShown ? "hideList" : "showList")}
      icon="sidebar"
      aria-expanded={listShown}
      className="text-ink"
      onClick={toggleList}
    />
  )
}
