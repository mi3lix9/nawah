// `/contacts/<id>`: somebody's profile beside the Contacts.
import { t } from "../../i18n.ts"
import { Empty, Failed, SkeletonRows } from "../../ui/index.ts"
import { PanePage } from "./PanePage.tsx"
import { PersonProfile, usePerson } from "./PersonProfile.tsx"

export const PersonPage = ({ id }: { id: string }) => {
  const { person: p, retry } = usePerson(id)
  return (
    <PanePage title={t("profile.title")}>
      {p === null ? (
        <SkeletonRows rows={5} />
      ) : p === "failed" ? (
        <Failed onRetry={retry} />
      ) : p === "gone" ? (
        <Empty alert icon="user" title={t("prof.failed")} text={t("prof.failedText")} />
      ) : (
        <PersonProfile p={p} />
      )}
    </PanePage>
  )
}
