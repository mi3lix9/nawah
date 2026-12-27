// Data the fake doesn't start with (`seed name`: after the app has started, `db` is the fake) and what a browser answers
// (`init name`: before the app).
const push = (permission: string, more = "") =>
  `Object.defineProperty(Notification, "permission", { configurable: true, get: () => "${permission}" }); ${more}`
const EVERY_DAY = "[0,1,2,3,4,5,6]"
const PHOTO = `const c = document.createElement("canvas"); c.width = c.height = 200; const g = c.getContext("2d"); g.fillStyle = "#3a7bd5"; g.fillRect(0, 0, 200, 200); g.fillStyle = "#ffd36e"; g.fillRect(50, 50, 100, 100);
  const photo = { contentType: "image/jpeg", data: c.toDataURL("image/jpeg").split(",")[1] };`

export const SEEDS: Readonly<Record<string, string>> = {
  granted: push(
    "granted",
    `PushManager.prototype.subscribe = async () => ({ toJSON: () => ({ endpoint: "https://push.example.com/x", keys: { p256dh: "a", auth: "b" } }), options: {} }); PushManager.prototype.getSubscription = async () => null`,
  ),
  denied: push("denied", `Notification.requestPermission = async () => "denied"`),
  // Asked, and the answer is no.
  refuses: push(
    "default",
    `Notification.requestPermission = async () => { Object.defineProperty(Notification, "permission", { get: () => "denied" }); return "denied" }`,
  ),
  nogeo: `navigator.geolocation.getCurrentPosition = (_, no) => no({ code: 1, message: "denied" })`,
  rules: `const s = db.statusRules, D = ${EVERY_DAY};
    const office = s.savePlace(null, { name: "Office", emoji: "🏢", radius: 200 }), home = s.savePlace(null, { name: "Home", emoji: "🏠", radius: 100 });
    const R = (id, emoji, text, when, set = {}) => ({ id, name: text, emoji, enabled: true, when, only: null, set: { emoji, text, dnd: false, away: false, ...set }, maxMinutes: null });
    s.saveGroup(null, { name: "Hybrid work", emoji: "🔀", presetId: null, enabled: true, rules: [
      R("r_office", "🏢", "At the office", { _tag: "place", placeId: office.id }),
      R("r_lunch", "☕", "Lunch", { _tag: "schedule", days: [0,1,2,3,4], start: "12:30", end: "13:30" }, { away: true }),
      R("r_home", "🏡", "Working from home", { _tag: "schedule", days: D, start: "00:00", end: "00:00" })] });
    s.saveGroup(null, { name: "Sleep", emoji: "😴", presetId: null, enabled: false, rules: [
      R("r_way", "🚌", "On the way", { _tag: "between", fromPlaceId: home.id, toPlaceId: office.id, maxMinutes: 60 }, { dnd: true })] })`,
  levels: `const g = [...db.groups.values()].find((x) => x.name === "Nawah Team"), rs = [...db.rooms.values()].filter((r) => r.groupId === g.id);
    db.chats.setLevel({ _tag: "Group", id: g.id }, "mentions"); db.chats.setLevel({ _tag: "Conversation", id: rs.at(-1).conversationId }, "nothing")`,
  deleted: `db.groupLife.remove("g_team")`,
  photo: `${PHOTO} db.setMyPhoto(photo); db.setGroupPhoto("g_team", photo)`,
}
