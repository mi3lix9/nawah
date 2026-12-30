// More Groups for the fake server: a very large one (`?big`), and seeing the Groups as a plain Member (`?as=member`).
import type { GroupId, MemberId, PersonId, SectionId } from "@nawah/contracts"
import type { FakeDb } from "./db.ts"

const DAY = 86_400_000
const FIRST = [
  "Sara",
  "Yusuf",
  "Lina",
  "Adam",
  "Noor",
  "Karim",
  "Huda",
  "Tariq",
  "Maya",
  "Bilal",
  "Rania",
  "Sami",
  "Dana",
  "Zaid",
]
const LAST = ["Saleh", "Nasser", "Darwish", "Khoury", "Mansour", "Farah", "Aziz", "Hamdan", "Rashid", "Badawi", "Qasim"]
const COLORS = ["#2c7dac", "#6c61df", "#b15f26", "#c04c68", "#31862f", "#1a8478"]
const SECTIONS = [
  ["Running", "🏃", 18],
  ["Races", "🏅", 24],
  ["Training", "💪", 20],
  ["Food", "🥗", 12],
  ["Gear", "👟", 14],
  ["Help", "🙋", 11],
] as const

/** City Runners: 1,248 Members, two of them admins, 100 Rooms in six Sections. */
export const seedBigGroup = (db: FakeDb, people = 1248) => {
  const now = db.now()
  const groupId = "g_big" as GroupId
  db.groups.set(groupId, {
    id: groupId,
    name: "City Runners",
    ownerId: db.meId as PersonId,
    photoUpdatedAt: null,
    createdAt: now - 80 * DAY,
  })
  const join = (id: string, role: "owner" | "admin" | "member") =>
    db.members.push({ groupId, memberId: id as MemberId, role, joinedAt: now - 60 * DAY, roleIds: [] })
  join(db.meId, "owner")
  join("p_hussein", "admin")
  for (let i = 0; i < people - 2; i++) {
    const id = `p_run${i}` as PersonId
    const displayName = `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}${i < 154 ? "" : ` ${Math.floor(i / 154) + 1}`}`
    db.people.set(id, {
      id,
      handle: `runner${i}`,
      displayName,
      avatarColor: COLORS[i % COLORS.length]!,
      photoUpdatedAt: null,
      createdAt: now - 70 * DAY,
      contact: null,
      deleted: false,
    })
    db.status.set(id, {
      personId: id,
      presence: i % 6 === 0 ? "online" : "offline",
      dnd: false,
      dndUntil: null,
      custom: null,
      lastSeen: null,
    })
    // One admin who joined after the 500 the server gives at once.
    join(id, i === 900 ? "admin" : "member")
  }
  db.addRoom(groupId, "general", null, "Everything about running", "💬")
  SECTIONS.forEach(([name, icon, count], s) => {
    const sectionId = `s_big${s}` as SectionId
    db.sections.set(sectionId, { id: sectionId, groupId, name, position: s })
    for (let k = 0; k < count; k++) db.addRoom(groupId, `${name.toLowerCase()}-${k + 1}`, sectionId, null, icon)
  })
}

/** Hussein owns every Group of mine; I hold no role in them. */
export const beMember = (db: FakeDb) => {
  for (const [id, g] of db.groups) {
    if (g.ownerId !== db.meId) continue
    if (!db.members.some((m) => m.groupId === id && m.memberId === "p_hussein")) continue
    db.groups.set(id, { ...g, ownerId: "p_hussein" as PersonId })
    db.members.forEach((m, i) => {
      if (m.groupId !== id) return
      if (m.memberId === "p_hussein") db.members[i] = { ...m, role: "owner" }
      if (m.memberId === db.meId) db.members[i] = { ...m, role: "member", roleIds: [] }
    })
  }
}
