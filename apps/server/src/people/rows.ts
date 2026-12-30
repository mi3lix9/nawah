import { DELETED_HANDLE, DELETED_NAME, type Person, type PersonId, type PersonWithStatus } from "@nawah/contracts"

export interface PersonRow {
  readonly id: string
  readonly handle: string
  readonly displayName: string
  readonly avatarColor: string
  readonly photoUpdatedAt: number | null
  readonly createdAt: number
}

export const PERSON_COLUMNS = "id, handle, display_name, avatar_color, photo_updated_at, created_at"
/** People with their account (handle, name, color). */
export const PERSON_FROM = "people JOIN accounts USING (id)"

export const toPerson = (r: PersonRow): Person => ({
  id: r.id as PersonId,
  handle: r.handle,
  displayName: r.displayName,
  avatarColor: r.avatarColor,
  photoUpdatedAt: r.photoUpdatedAt,
  createdAt: r.createdAt,
  contact: null,
  deleted: false,
})

/** What is left of a deleted account: whoever has its messages can still say whose they are. */
export const deletedPerson = (id: string): PersonWithStatus => ({
  person: {
    id: id as PersonId,
    handle: DELETED_HANDLE,
    displayName: DELETED_NAME,
    avatarColor: "#8e8e93",
    photoUpdatedAt: null,
    createdAt: 0,
    contact: null,
    deleted: true,
  },
  status: {
    personId: id as PersonId,
    presence: "offline",
    dnd: false,
    dndUntil: null,
    custom: null,
    lastSeen: null,
  },
})
