import { t } from "../i18n.ts"
import { Button, Empty } from "../ui/index.ts"
import { goHome } from "./nav.ts"

export const NotFoundPane = () => (
  <Empty
    icon="search"
    title={t("start.lostTitle")}
    text={t("start.lostSub")}
    action={
      <Button variant="main" onClick={goHome}>
        {t("common.backToChats")}
      </Button>
    }
  />
)
