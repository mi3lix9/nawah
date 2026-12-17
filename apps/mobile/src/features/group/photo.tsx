import { photoKey } from "@nawah/client"
import type { Group } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { useSession } from "../../bridge/provider.tsx"
import { usePhoto } from "../../components/photo.tsx"
import { Avatar } from "../../components/ui.tsx"

/** The Group photo, or its initials on a colored square as before. */
export const GroupAvatar = ({ group, size }: { group: Group; size: number }) => {
  const session = useSession()
  const photo = usePhoto(photoKey(group), () => session.call("groups.photo", { groupId: group.id }))
  return <Avatar name={group.name} color={colorFor(group.name)} shape="square" size={size} photo={photo} />
}
