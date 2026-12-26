import { t } from "../../i18n.ts"

/** "6 members · 2 Bots" */
export const memberCount = (people: number, bots: number) =>
  [t("group.members", { count: people }), bots > 0 ? t("group.bots", { count: bots }) : null]
    .filter(Boolean)
    .join(" · ")
