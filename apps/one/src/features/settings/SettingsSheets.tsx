// The sheets of Settings that open from any screen. Each draws its own header and foot.
import { type ReactNode, useRef } from "react"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { EditFolderSheet } from "../folders/EditFolderSheet.tsx"
import { ConfirmBlock, EditContact, PickPeople } from "../privacy/PrivacySheets.tsx"
import { PersonSafety } from "../reports/PersonSafety.tsx"
import { ReportSheet } from "../reports/ReportSheet.tsx"
import { StatusSheet } from "../status/StatusSheet.tsx"
import { AccountSheet } from "./AccountSheet.tsx"
import { InviteSheet } from "./InviteSheet.tsx"
import { PasswordSheet } from "./PasswordSheet.tsx"
import { SignOutSheet } from "./SignOutSheet.tsx"

/** What each sheet is about: another key is another sheet. */
const draw = (s: Sheet, open: boolean): readonly [key: string, node: ReactNode] | null => {
  const o = { open, onClose: () => openSheet(null) }
  switch (s._tag) {
    case "Account":
      return ["account", <AccountSheet {...o} opener={s.opener} />]
    case "Status":
      return ["status", <StatusSheet {...o} />]
    case "ChangePassword":
      return ["password", <PasswordSheet {...o} />]
    case "SignOut":
      return ["out", <SignOutSheet {...o} />]
    case "MyInvite":
      return ["invite", <InviteSheet {...o} />]
    case "EditFolder":
      return [`folder:${s.folderId}`, <EditFolderSheet {...o} s={s} />]
    case "EditContact":
      return [`contact:${s.personId}`, <EditContact {...o} s={s} />]
    case "ConfirmBlock":
      return [`block:${s.personId}:${s.block}`, <ConfirmBlock {...o} s={s} />]
    case "PersonSafety":
      return [`safety:${s.id}`, <PersonSafety {...o} id={s.id} name={s.name} />]
    case "Report":
      return [`report:${s.target.kind}:${s.target.id}`, <ReportSheet ask={s} open={open} />]
    case "PickPeople":
      return [`people:${s.target}:${s.key}`, <PickPeople {...o} s={s} />]
    default:
      return null
  }
}

/** `SheetHost` leaves these to `SettingsSheets`. */
export const isSettingsSheet = (s: Sheet | null) => s !== null && draw(s, true) !== null

export const SettingsSheets = ({ sheet }: { sheet: Sheet | null }) => {
  // One on its way out keeps what it showed; opened again it starts anew.
  const last = useRef<{ sheet: Sheet | null; turn: number; open: boolean }>({ sheet: null, turn: 0, open: false })
  const open = isSettingsSheet(sheet)
  if (open && !last.current.open) last.current.turn++
  last.current.open = open
  if (open) last.current.sheet = sheet
  const drawn = last.current.sheet ? draw(last.current.sheet, open) : null
  return drawn ? <Kept key={`${last.current.turn}:${drawn[0]}`}>{drawn[1]}</Kept> : null
}
const Kept = ({ children }: { children: ReactNode }) => children
