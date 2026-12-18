// Port of apps/web/src/shell/HomeList.ts (HomeList). Placeholder until the feature agent fills it.
import { Placeholder } from "../../app/Placeholder.tsx"

/** `rail`: the collapsed list (avatars only) on a wide screen. */
export const HomeList = ({ rail }: { rail: boolean }) => <Placeholder name="HomeList" props={{ rail }} />

/** The phone's bottom bar (Chats, Settings) under the list and the Settings list; web only (native has Tabs). */
export const BottomBar = () => <Placeholder name="BottomBar" />
