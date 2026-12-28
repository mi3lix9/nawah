// Data the fake doesn't start with (`seed name`: after the app has started, `db` is the fake) and what a browser answers
// (`init name`: before the app).
const push = (permission: string, more = "") =>
  `Object.defineProperty(Notification, "permission", { configurable: true, get: () => "${permission}" }); ${more}`
const EVERY_DAY = "[0,1,2,3,4,5,6]"
const ATLAS = `const atlas = [...db.bots.values()].find((b) => b.handle === "atlas"), chat = [...db.conversations.values()].find((c) => c.botId === atlas.id);`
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
  nomic: `navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("denied", "NotAllowedError") }; const asks = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = async (d) => (d.name === "microphone" ? Object.assign(new EventTarget(), { state: "denied", name: "microphone", onchange: null }) : asks(d))`,
  drag: `const data = new DataTransfer(); data.items.add(new File(["x"], "sea.jpg", { type: "image/jpeg" }));
    for (const type of ["dragenter", "dragover"]) document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }))`,
  poll: `const c = [...db.rooms.values()].find((r) => r.name === "family").conversationId;
    db.emit({ _tag: "MessageUpserted", message: db.insertMessage({ conversationId: c, authorId: db.meId, body: "", content: { _tag: "poll", poll: { question: "Where to on Friday?", options: [{ id: "a", text: "The sea" }, { id: "b", text: "The desert" }], multiple: false, anonymous: false, quiz: false }, tallies: [], mine: [], voters: 0, closedAt: null } }) })`,
  packgone: `const [id] = [...db.stickers.packs].find(([, p]) => JSON.stringify(p).includes("Shape crew")); db.stickers.deletePack(id)`,
  offline: `db.trouble.setOnline(false)`,
  openask: `const c = [...db.conversations.values()].find((x) => x.request); history.pushState(null, "", "/c/" + c.id + location.search); dispatchEvent(new PopStateEvent("popstate"))`,
  read: `const room = [...db.rooms.values()].find((r) => r.name === "general" && r.groupId === "g_team").conversationId;
    db.setMark(room, "p_hussein", "readSeq", db.messages.get(room).at(-1).seq)`,
  typing: `const c = [...db.rooms.values()].find((r) => r.name === "family").conversationId;
    for (const memberId of ["p_mama", "p_zahraa"]) db.emit({ _tag: "Typing", conversationId: c, threadRootId: null, memberId })`,
  long: `const c = [...db.rooms.values()].find((r) => r.name === "family").conversationId;
    const say = (authorId, body) => db.emit({ _tag: "MessageUpserted", message: db.insertMessage({ conversationId: c, authorId, body }) });
    say("p_mama", "https://example.com/a/very/long/address/that/does/not/break/anywhere/at/all?with=many&other=parts");
    say("p_zahraa", "Chapter 4 is where it all comes together. ".repeat(22)); say("p_ali", "L" + "o".repeat(90) + "ng");
    say("p_zahraa", "Steps:\\n\\n3. Pack\\n4. Go\\n\\n\`\`\`ts\\nconst line = 'a line of code that is much wider than a phone is, so it has to scroll'\\n\`\`\`")`,
  album: `const pic = (a, name) => db.addMedia({ name, kind: "image", width: 1200, height: 900 }, "image/svg+xml", 0, "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" fill="' + a + '"/></svg>'));
    const chat = [...db.conversations.values()].find((x) => x.kind === "chat" && db.participants.get(x.id).has("p_mama"));
    db.emit({ _tag: "MessageUpserted", message: db.insertMessage({ conversationId: chat.id, authorId: db.meId, body: "The trip", content: { _tag: "media", items: [pic("#3b82f6", "sea.jpg"), pic("#10b981", "forest.jpg"), pic("#f59e0b", "desert.jpg")] } }) })`,
  photo: `${PHOTO} db.setMyPhoto(photo); db.setGroupPhoto("g_team", photo)`,
  botoff: `${ATLAS} db.setBotStatus(atlas.id, "off", "off, messages wait")`,
  onechat: `${ATLAS} db.updateBot(atlas.id, { chatMode: "single" })`,
  instructed: `${ATLAS} db.updateBot(atlas.id, { soul: "Calm and short.", instructions: "Read the notes in docs/ first.\\nAnswer in three points at most." })`,
  // A Bot nobody has written to yet.
  newbot: `const { t3ProjectId, connectorId } = [...db.bots.values()].find((b) => b.handle === "atlas");
    const rex = db.createBot({ connectorId, t3ProjectId, handle: "rex", displayName: "Rex", replyIn: "mention", runtimeMode: "auto", model: null });
    db.openBotChat(rex.id)`,
  manythreads: `${ATLAS} for (let i = 60; i > 0; i--) {
      const createdAt = Date.now() - i * 5 * 3600e3;
      const asked = db.insertMessage({ conversationId: chat.id, authorId: db.meId, body: i % 7 === 0 ? "راجع ملاحظات الاجتماع رقم " + i : "Task " + i + (i % 5 === 0 ? ": read every note of the last quarter and write down what we promised to whom" : ": check the site"), createdAt });
      db.insertMessage({ conversationId: chat.id, authorId: atlas.id, kind: "bot-reply", threadRootId: asked.id, body: "Done.", createdAt: createdAt + 6e4 });
    }`,
  // The Bots of the team run have done all the steps they may.
  runlimit: `const run = [...db.agents.teamRuns.values()][0]; db.agents.setRun({ ...run, state: "limit", maxSteps: run.steps.length })`,
  // Atlas was made from a template that has a newer version since, and I changed its instructions.
  newversion: `${ATLAS} const ts = db.templates, kept = [...ts.all.values()].find((k) => k.versions[0].name === "Writer"), from = kept.versions[0];
    ts.made.set(atlas.id, { key: [...ts.all].find(([, k]) => k === kept)[0], from, skills: from.skills });
    db.updateBot(atlas.id, { soul: from.soul, instructions: from.instructions + "\\nAlways in Arabic." });
    ts.release(kept.ref, { soul: from.soul + "\\nKind, and never in a hurry.", instructions: from.instructions.replace(/\\n.*$/, "") + "\\nAsk who will read it.", description: "Drafts, edits and shortens your text" });
    db.saveBot({ ...db.bots.get(atlas.id), template: ts.info(kept, ts.made.get(atlas.id)) })`,
  noupdate: `db.trouble.fail.add("templates.updateFor")`,
  inbox: `history.pushState(null, "", "/inbox" + location.search); dispatchEvent(new PopStateEvent("popstate"))`,
}
