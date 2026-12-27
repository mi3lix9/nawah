// The permissions in the order and the groups a role's page shows them; every one is in exactly one group.
import type { Permission } from "@nawah/contracts"
import { t } from "../../../i18n.ts"

export const FLAG_GROUPS = [
  {
    key: "general",
    flags: [
      "Administrator",
      "ManageGroup",
      "ManageRoles",
      "ManageRooms",
      "CreateInvites",
      "RemoveMembers",
      "BanMembers",
      "ManageStickers",
    ],
  },
  { key: "tidy", flags: ["ManageMessages", "ManageThreads", "PinMessages", "MentionEveryone"] },
  {
    key: "rooms",
    flags: ["ViewRoom", "SendMessages", "SendInThreads", "CreateThreads", "AttachMedia", "CreatePolls", "React"],
  },
  { key: "bots", flags: ["UseBots", "AddBots", "ManageBots"] },
] as const satisfies ReadonlyArray<{ readonly key: string; readonly flags: ReadonlyArray<Permission> }>

/** What can be different in one Room, in the order its page shows it. */
export const ROOM_CAN = [
  "ViewRoom",
  "SendMessages",
  "SendInThreads",
  "CreateThreads",
  "AttachMedia",
  "CreatePolls",
  "React",
  "ManageMessages",
  "ManageThreads",
  "PinMessages",
  "MentionEveryone",
  "UseBots",
] as const satisfies ReadonlyArray<Permission>

export const flagWords = (flag: Permission) => ({ label: t(`perm.flag.${flag}`), sub: t(`gs.about.${flag}`) })
