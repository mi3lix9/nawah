// What goes and what stays when an account is deleted: the same words before signing in and after.
import type { DeletionPlan } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { Row, RowGroup, Section } from "../../ui/index.ts"

/** `goes`: my Groups and Channels with nobody else in them; null while nobody is signed in, or knows yet. */
export const DeletionFacts = ({ goes, className }: { goes: DeletionPlan["goes"] | null; className?: string }) => {
  const group = className === undefined ? {} : { className }
  return (
    <>
      <Section title={t("del.goes")}>
        <RowGroup {...group}>
          <Row icon="user" label={t("del.you")} sub={t("del.youSub")} />
          <Row icon="chat" label={t("del.words")} sub={t("del.wordsSub")} />
          <Row icon="bot" label={t("del.bots")} sub={t("del.botsSub")} />
          {goes === null ? <Row icon="users" label={t("del.alone")} /> : null}
          {(goes ?? []).map((o) => (
            <Row
              key={o.id}
              icon={o.kind === "group" ? "users" : "megaphone"}
              label={<bdi>{o.name}</bdi>}
              sub={t(o.kind === "group" ? "del.aloneGroup" : "del.aloneChannel")}
            />
          ))}
        </RowGroup>
      </Section>
      <Section title={t("del.stays")}>
        <RowGroup {...group}>
          <Row icon="forward" label={t("del.others")} sub={t("del.othersSub")} />
          <Row icon="megaphone" label={t("del.posts")} sub={t("del.postsSub")} />
          <Row icon="smile" label={t("del.stickers")} sub={t("del.stickersSub")} />
          <Row icon="laptop" label={t("del.t3")} sub={t("del.t3Sub")} />
        </RowGroup>
      </Section>
    </>
  )
}
