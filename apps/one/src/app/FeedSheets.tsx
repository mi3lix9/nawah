// The sheets of the Feed, Channels, Stories, Contacts and profiles that open from any screen.
import type { ReactNode } from "react"
import { AddPerson } from "../features/contacts/AddPerson.tsx"
import { ChatLevel } from "../features/profile/ChatLevel.tsx"
import { InvitePerson } from "../features/contacts/InvitePerson.tsx"
import {
  DeletePost,
  EditPost,
  FindChannel,
  FollowTopics,
  LinkChannel,
  MyChannels,
  NewChannel,
  PostEmoji,
  PostTopic,
  SearchChannel,
  ShowIn,
  ShowInGroup,
} from "../features/channels/sheets.tsx"
import { PhotoStage } from "../features/profile/PhotoStage.tsx"
import { ProfileSheet } from "../features/profile/ProfileSheet.tsx"
import { MyStory } from "../features/stories/MyStory.tsx"
import { useKeptSheet } from "./keptSheet.ts"
import { openSheet, type Sheet } from "./ui.ts"

const draw = (s: Sheet, open: boolean): ReactNode => {
  const o = { open, onClose: () => openSheet(null) }
  switch (s._tag) {
    case "NewChannel":
      return <NewChannel {...o} />
    case "FindChannel":
      return <FindChannel {...o} />
    case "ManageChannels":
      return <MyChannels {...o} />
    case "ShowIn":
      return <ShowIn {...o} s={s} />
    case "FollowTopics":
      return <FollowTopics {...o} channelId={s.channelId} />
    case "LinkChannel":
      return <LinkChannel {...o} groupId={s.groupId} />
    case "ShowInGroup":
      return <ShowInGroup {...o} channelId={s.channelId} />
    case "SearchChannel":
      return <SearchChannel {...o} channelId={s.channelId} />
    case "PostTopic":
      return <PostTopic {...o} s={s} />
    case "EditPost":
      return <EditPost {...o} message={s.message} />
    case "DeletePost":
      return <DeletePost {...o} messageId={s.messageId} />
    case "PostEmoji":
      return <PostEmoji {...o} messageId={s.messageId} />
    case "AddPerson":
      return <AddPerson {...o} {...(s.query ? { query: s.query } : {})} />
    case "InvitePerson":
      return <InvitePerson {...o} />
    case "ChatLevel":
      return <ChatLevel {...o} chat={s.chat} name={s.name} />
    case "MyStory":
      return <MyStory {...o} groupId={s.groupId ?? null} />
    case "Profile":
      return <ProfileSheet {...o} id={s.id} />
    case "PhotoView":
      return open ? <PhotoStage photo={s.key} name={s.name} color={s.color} onClose={o.onClose} /> : null
    default:
      return undefined
  }
}

/** `SheetHost` leaves these to `FeedSheets`. */
export const isFeedSheet = (s: Sheet | null): boolean => s !== null && draw(s, false) !== undefined
const is = (s: Sheet): s is Sheet => isFeedSheet(s)

export const FeedSheets = () => {
  const kept = useKeptSheet(is)
  return kept ? <Kept key={kept.turn}>{draw(kept.sheet, kept.open)}</Kept> : null
}
const Kept = ({ children }: { children: ReactNode }) => children
