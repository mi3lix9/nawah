import { Stack } from "expo-router"
import { useHeaderLook } from "../../../layout/header.ts"

/** The Chats tab's own native header: large title, search bar and New. Chats open on the root stack, over the tabs. */
export default function ChatsLayout() {
  return <Stack screenOptions={useHeaderLook()} />
}
