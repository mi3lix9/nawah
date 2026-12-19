import type { Person, PersonId } from "@nawah/contracts"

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
})
