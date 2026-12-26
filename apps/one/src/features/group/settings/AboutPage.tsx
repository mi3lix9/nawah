// Group settings › Name and photo, and whose Group it is.
import { type GroupView, shownName } from "@nawah/client"
import { useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Row, RowGroup, Section, useToast } from "../../../ui/index.ts"
import { GroupAvatar, PersonAvatar, photoKey } from "../../shell/avatars.tsx"
import { reloadGroup } from "../data.ts"
import { useMembers } from "../members.ts"
import { PhotoError, PhotoMenu } from "../PhotoMenu.tsx"
import { pickPhoto } from "../pick.ts"
import { Page } from "./Page.tsx"
import { SavedField } from "./SavedField.tsx"

export const AboutPage = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const toast = useToast()
  const { members } = useMembers(view)
  const [error, setError] = useState<string | null>(null)
  const { group } = view
  const owner = members?.people.find((p) => p.person.id === group.ownerId)
  const key = photoKey(group)
  const setPhoto = (photo: { contentType: "image/jpeg"; data: string } | null) => {
    setError(null)
    return session.call("groups.setPhoto", { groupId: group.id, photo }).then(
      () => reloadGroup(session, group.id),
      (e: Error) => setError(e.message),
    )
  }
  const pick = () =>
    void pickPhoto().then(
      (photo) => photo && setPhoto(photo),
      (e: Error) => setError(e.message),
    )
  return (
    <Page title={t("gs.about")}>
      <div className="flex flex-col items-center gap-3 pt-2 pb-3">
        <PhotoMenu
          avatar={<GroupAvatar group={group} size={96} />}
          kind="group"
          pick={pick}
          view={key ? () => openSheet({ _tag: "PhotoView", key, name: group.name }) : null}
          remove={key ? () => void setPhoto(null) : null}
        />
        <PhotoError reason={error} />
      </div>
      <SavedField
        label={t("gs.groupName")}
        value={group.name}
        maxLength={80}
        bad={t("gs.groupNeedsName")}
        save={(name) =>
          session.call("groups.update", { groupId: group.id, name }).then(
            () => reloadGroup(session, group.id).then(() => true),
            (e: Error) => {
              toast(e.message)
              return false
            },
          )
        }
      />
      {owner ? (
        <Section title={t("gs.owner")}>
          <RowGroup>
            <Row
              lead={<PersonAvatar person={owner.person} size={40} />}
              label={<bdi>{shownName(owner.person)}</bdi>}
              sub={<bdi dir="ltr">@{owner.person.handle}</bdi>}
              onClick={() => openSheet({ _tag: "Profile", id: owner.person.id })}
            />
          </RowGroup>
        </Section>
      ) : null}
    </Page>
  )
}
