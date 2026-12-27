// The way to the search from a screen that has no search field of its own.
import { t } from "../../i18n.ts"
import { IconButton } from "../../ui/index.ts"
import { openFind } from "./findState.ts"

export const SearchButton = () => <IconButton label={t("list.search")} icon="search" onClick={openFind} />
