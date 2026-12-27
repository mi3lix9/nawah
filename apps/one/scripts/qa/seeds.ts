// Data the fake doesn't start with (`seed name`: after the app has started, `db` is the fake) and what a browser answers
// (`init name`: before the app).
const push = (permission: string, more = "") =>
  `Object.defineProperty(Notification, "permission", { configurable: true, get: () => "${permission}" }); ${more}`
const EVERY_DAY = "[0,1,2,3,4,5,6]"
const ATLAS = `const atlas = [...db.bots.values()].find((b) => b.handle === "atlas"), chat = [...db.conversations.values()].find((c) => c.botId === atlas.id);`
const PHOTO = `const c = document.createElement("canvas"); c.width = c.height = 200; const g = c.getContext("2d"); g.fillStyle = "#3a7bd5"; g.fillRect(0, 0, 200, 200); g.fillStyle = "#ffd36e"; g.fillRect(50, 50, 100, 100);
  const photo = { contentType: "image/jpeg", data: c.toDataURL("image/jpeg").split(",")[1] };`
const HUSSEIN = `const chat = db.openChat("p_hussein"), me = db.meId;`
/** Says something in `chat`, as it does when it arrives. */
const SAY = `const say = (who, body, more) => { const message = db.insertMessage({ conversationId: chat.id, authorId: who, body, ...more }); db.emit({ _tag: "MessageUpserted", message }); return message };`
const ROOM = (name: string) =>
  `const r = [...db.rooms.values()].find((x) => x.name === "${name}"), chat = { id: r.conversationId }, me = db.meId;`
const DRAWN = `const draw = (sky, hill) => "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="' + sky + '"/><circle cx="600" cy="160" r="70" fill="#fff3c4"/><path d="M0 420L220 240L420 420L560 300L800 460V600H0Z" fill="' + hill + '"/></svg>');
  const pic = (sky, hill) => db.addMedia({ name: "photo.svg", kind: "image", width: 800, height: 600 }, "image/svg+xml", 4e5, draw(sky, hill));
  const five = () => [["#2d2a4a","#3d3a6b"],["#8fd0ea","#2f8bb8"],["#f3b57a","#c9682f"],["#cfe6da","#3f7d63"],["#e9b36a","#b9682c"]].map(([a, b]) => pic(a, b)); const media = (...items) => ({ content: { _tag: "media", items } });`
/** Throws what the fake server throws: `refuse(tag, words)`. */
const REFUSE = `let Refusal; try { db.approval("nothing") } catch (e) { Refusal = e.constructor } const refuse = (tag, words) => { throw new Refusal(tag, words) };`
/** Files put into the message box, as by a paste. */
const PASTE = (files: string) =>
  `const d = new DataTransfer(); for (const x of await (async () => { ${files} })()) d.items.add(x); document.querySelector("[data-composer] [data-editor]").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }))`
const PHOTOS = (n: number) =>
  `const c = document.createElement("canvas"); c.width = 800; c.height = 600; const g = c.getContext("2d"), out = []; for (let i = 0; i < ${n}; i++) { g.fillStyle = ["#3d3a6b", "#2f8bb8", "#c9682f", "#3f7d63"][i % 4]; g.fillRect(0, 0, 800, 600); g.fillStyle = "#fff3c4"; g.beginPath(); g.arc(600, 160, 70, 0, 7); g.fill(); const b = await new Promise((r) => c.toBlob(r)); out.push(new File([b], "p" + i + ".png", { type: "image/png" })) } return out`
/** A file that says it is bigger than it is. */
const BIG = `const f = new File(["x"], "trip-film.mov", { type: "video/quicktime" }); const real = Object.getOwnPropertyDescriptor(Blob.prototype, "size").get; Object.defineProperty(Blob.prototype, "size", { configurable: true, get() { return this.name === "trip-film.mov" ? 240 * 1048576 : real.call(this) } });`

export const SEEDS: Readonly<Record<string, string>> = {
  granted: push(
    "granted",
    `Notification.requestPermission = async () => "granted"; PushManager.prototype.subscribe = async () => ({ toJSON: () => ({ endpoint: "https://push.example.com/x", keys: { p256dh: "a", auth: "b" } }), options: {} }); PushManager.prototype.getSubscription = async () => null`,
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
  // ── a chat with every kind of message ──
  media: `${HUSSEIN} ${SAY} ${DRAWN} say(me, "The valley at night", media(...five()));
    say("p_hussein", "", media(db.addMedia({ name: "night.mp4", kind: "video", width: 1280, height: 720, durationMs: 24000 }, "video/mp4", 9e6, "")));
    say("p_hussein", "", media(db.addMedia({ name: "voice.webm", kind: "voice", durationMs: 18000, waveform: Array.from({ length: 48 }, (_, i) => Math.round(16 + 15 * Math.sin(i * 0.9))) }, "audio/webm", 9e4, "")))`,
  files: `${HUSSEIN} ${SAY} ${DRAWN} say("p_hussein", "", media(db.addMedia({ name: "Quarterly report with the final numbers.pdf", kind: "file" }, "application/pdf", 2516582, "")));
    const link = say("p_hussein", "Look at this place https://camps.example/valley"); db.replace({ ...link, linkPreview: { url: "https://camps.example/valley", title: "The quiet valley camp", description: "Open all winter, tents and fire places", siteName: "camps.example", image: pic("#cfe6da", "#3f7d63") } });
    say(me, "", media(db.addMedia({ name: "morning-song.mp3", kind: "audio", durationMs: 192000 }, "audio/mpeg", 4299161, "")))`,
  cards: `${ROOM("general")} ${SAY} const poll = say("p_zahraa", "", { content: { _tag: "poll", poll: { question: "Where do we go on Saturday?", options: [{ id: "a", text: "The valley" }, { id: "b", text: "The sea" }, { id: "c", text: "The farm" }], multiple: false, anonymous: true }, tallies: [], mine: [], voters: 0, closed: false } });
    db.votes.set(poll.id, new Map([[me, ["a"]], ["p_hussein", ["a"]], ["p_omar", ["a"]], ["p_hassan", ["b"]]])); db.replace(poll);
    const list = say("p_hassan", "", { content: { _tag: "todo", todo: { title: "Things to bring", items: [{ id: "a", text: "Tent" }, { id: "b", text: "Water" }, { id: "c", text: "Big blanket" }], othersCanMark: true }, done: [] } });
    db.marks.set(list.id, [{ itemId: "a", by: "p_hassan", at: Date.now() }]); db.replace(list)`,
  places: `${HUSSEIN} ${SAY} say("p_hussein", "", { content: { _tag: "location", location: { latitude: 24.7, longitude: 46.6, title: "The quiet valley camp", address: null } } });
    say("p_hussein", "", { content: { _tag: "contact", contact: { name: "Omar Haddad", phone: null, email: null, memberId: "p_omar" } } })`,
  // ── writing and sending ──
  slowsend: `db.trouble.slow.set("messages.send", 60000)`,
  refused: `db.trouble.refuse = "You were muted here."`,
  slowup: `db.trouble.upload = 60000`,
  upfails: `db.trouble.upload = 400; setTimeout(() => db.trouble.setOnline(false), 200); setTimeout(() => db.trouble.setOnline(true), 1200)`,
  paste3: PASTE(PHOTOS(3)),
  paste14: PASTE(PHOTOS(14)),
  pastefiles: PASTE(
    `return [new File(["x".repeat(49152)], "Packing list for the trip.xlsx"), new File(["x".repeat(2516582)], "Quarterly report with the final numbers.pdf", { type: "application/pdf" })]`,
  ),
  pastebig: `${BIG} ${PASTE('return [f, new File(["x".repeat(2516582)], "Quarterly report with the final numbers.pdf", { type: "application/pdf" })]')}`,
  pasteonlybig: `${BIG} ${PASTE("return [f]")}`,
  mic: `navigator.permissions.query = async () => ({ state: "granted", onchange: null, addEventListener() {}, removeEventListener() {} });
    navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), o = c.createOscillator(), d = c.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }`,
  // ── Threads, requests, the list ──
  replied: `const list = [...db.messages.values()].flat(), root = list.find((m) => m.body.startsWith("Plan for this week"));
    const message = db.insertMessage({ conversationId: root.conversationId, authorId: db.meId, body: "Thanks! I'll use it", threadRootId: root.id }); db.publish(message)`,
  blockomar: `db.openChat("p_omar"); db.addBlock("p_omar")`,
  accepted: `const c = db.receiveRequest("p_mahdi", "Hi Ali, Hassan gave me your name. Can I ask about the book club?"); db.accepted(c.id)`,
  fewpins: `for (const r of db.homeRows().filter((r) => r.type === "group").slice(0, 2)) db.folders.pin(null, { _tag: "Group", id: r.group.id }, true)`,
  // ── Bots ──
  storynot: `db.trouble.fail.add("stories.post")`,
  nearlimit: `document.execCommand("insertText", false, "The valley is two hours away, and Hassan brings the food. ".repeat(133) + "We meet at eight.")`,
  gosettings: `history.pushState(null, "", "/settings" + location.search); dispatchEvent(new PopStateEvent("popstate"))`,
  shortlink: `const real = db.createLink.bind(db); db.createLink = () => ({ ...real(), expiresAt: Date.now() + 900 })`,
  rulespaused: `db.statusRules.pause(Date.now() + 2 * 3600e3)`,
  // ── a Bot's turn, held where it is ──
  botstart: `const later = db.later; db.later = function (ms, f) { return ms > 150 ? 0 : later.call(this, ms, f) }`,
  botearly: `const later = db.later; db.later = function (ms, f) { return ms > 1500 ? 0 : later.call(this, ms, f) }`,
  onlyfiles: `const ask = db.requestApproval; db.requestApproval = function (turn, tool, ...x) { return tool === "file_change" ? ask.call(this, turn, tool, ...x) : undefined }`,
  bottable: `${ATLAS} const root = db.insertMessage({ conversationId: chat.id, authorId: db.meId, body: "Who does what this week?" }); db.publish(root);
    db.publish(db.insertMessage({ conversationId: chat.id, authorId: atlas.id, kind: "bot-reply", threadRootId: root.id, body: "Three things are open. Icons need a decision.\\n\\n| Task | Who | Due | State |\\n|---|---|---|---|\\n| Login fix | Hussein Al-Hakim | Thu | Ready |\\n| Icons | Zahraa Ali | Fri | Needs you |\\n| News page | Omar Haddad | Mon | Not started |" }))`,
  slowask: `const real = window.setTimeout; window.setTimeout = (f, ms, ...x) => (ms > 2000 && ms < 3000 ? 0 : real(f, ms, ...x))`,
  // ── Stories ──
  storyhangs: `for (const [k, v] of db.media) db.media.set(k, { ...v, url: "http://10.255.255.1/x.jpg" })`,
  storybroken: `for (const [k, v] of db.media) db.media.set(k, { ...v, url: "/nothing-here.jpg" })`,
  storyoffline: `for (const [k, v] of db.media) db.media.set(k, { ...v, url: "/nothing-here.jpg" }); db.trouble.setOnline(false)`,
  // ── files picked in the system's own window ──
  picksphoto: `HTMLInputElement.prototype.click = async function () { if (this.type !== "file") return; const d = new DataTransfer(); for (const f of await (async () => { ${PHOTOS(1)} })()) d.items.add(f); this.files = d.files; this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true })) }`,
  picksmany: `HTMLInputElement.prototype.click = async function () { if (this.type !== "file") return; const d = new DataTransfer(); for (const f of await (async () => { ${PHOTOS(5)} })()) d.items.add(f); this.files = d.files; this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true })) }`,
  film: `const c = document.createElement("canvas"); c.width = 640; c.height = 360; const g = c.getContext("2d"), rec = new MediaRecorder(c.captureStream(20), { mimeType: "video/webm" }), parts = []; rec.ondataavailable = (e) => parts.push(e.data); rec.start();
    for (let i = 0; i < 30; i++) { g.fillStyle = "#2d2a4a"; g.fillRect(0, 0, 640, 360); g.fillStyle = "#fff3c4"; g.beginPath(); g.arc(100 + i * 12, 110, 40, 0, 7); g.fill(); await new Promise((r) => setTimeout(r, 40)) } await new Promise((r) => { rec.onstop = r; rec.stop() }); window.filmed = new Blob(parts, { type: "video/webm" });
    ${HUSSEIN} ${SAY} say("p_hussein", "", { content: { _tag: "media", items: [db.addMedia({ name: "night.webm", kind: "video", width: 640, height: 360, durationMs: 1200 }, "video/webm", 9e6, URL.createObjectURL(window.filmed))] } })`,
  picksfilm: `HTMLInputElement.prototype.click = function () { if (this.type !== "file") return; const d = new DataTransfer(); d.items.add(new File([window.filmed], "sea.webm", { type: "video/webm" })); this.files = d.files; this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true })) }`,
  // ── a Bot's settings, changed from two sides ──
  botnosave: `for (const x of ["bots.update", "agents.setNotes"]) db.trouble.fail.add(x)`,
  botsaves: `db.trouble.fail.clear()`,
  notechanged: `const b = [...db.bots.values()].find((x) => x.handle === "atlas"); db.agents.setNotes(b.id, db.agents.getNotes(b.id).replace("on Thursdays", "every second Thursday") + "\\n- Omar is away until Sunday."); db.saveBot(db.bots.get(b.id))`,
  askclosed: `const s = db.summaries, group = [...db.groups.values()].find((g) => g.name === "Product team").id, choice = s.choice; s.choice = function (bot, at) { return at === group ? { ...choice.call(this, bot, at), followUps: false } : choice.call(this, bot, at) }`,
  upbroken: `const real = db.addMedia; db.addMedia = function () { throw Object.assign(new Error("The connection dropped."), { _tag: "Invalid" }) }; void real`,
  gofolders: `history.pushState(null, "", "/settings/folders" + location.search); dispatchEvent(new PopStateEvent("popstate"))`,
  up: `document.querySelector("[data-pane=main] [role=log]").closest("[style*=overflow], .overflow-y-auto")?.scrollBy(0, -900); for (const e of document.querySelectorAll("[data-pane=main] *")) if (e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollBy(0, -900)`,
  quickhold: `const b = document.querySelector('[aria-label="Record a voice message"]'), r = b.getBoundingClientRect(), at = { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: r.x + 20, clientY: r.y + 20, button: 0, buttons: 1 };
    b.dispatchEvent(new PointerEvent("pointerdown", at)); await new Promise((f) => setTimeout(f, 420)); b.dispatchEvent(new PointerEvent("pointerup", { ...at, buttons: 0 }))`,
  badtoken: `${REFUSE} db.agents.saveConnection = () => refuse("Invalid", "Telegram doesn't know this key. Copy it again.")`,
  pickblock: `[...document.querySelectorAll("[role=menuitem]")].find((e) => e.textContent === "Block").click()`,
  confirmblock: `[...document.querySelectorAll("[data-surface] button")].findLast((e) => e.textContent.startsWith("Block")).click()`,
  ended: `db.trouble.end()`,
  tags: `${ROOM("general")} ${SAY} say("p_hussein", "The notes are ready #release"); say("p_zahraa", "New icons #design #release"); say("p_hassan", "Who can look? #help")`,
  readonly: `const l = db.roleBook.rolesOf("g_team"); l[0] = { ...l[0], permissions: ["ViewRoom"] }; db.emitGroup("g_team")`,
  toolong: `document.execCommand("insertText", false, "The valley is two hours away, and Hassan brings the food. ".repeat(143))`,
  picktext: `const e = document.querySelector("[data-composer] [data-editor]"); e.focus(); getSelection().selectAllChildren(e)`,
  grouppicture: `${ROOM("family")} ${SAY} ${DRAWN} say("p_mama", "Look who came to visit", media(pic("#f3b57a", "#c9682f"))); say(me, "So big already!")`,
  banned: `db.roleBook.ban("g_team", "p_omar", "Ads"); db.emitGroup("g_team")`,
  listdown: `document.querySelector("[data-pane=list] nav[aria-label] > div").scrollTo(0, 500)`,
  asks: `const ask = db.requestApproval; db.requestApproval = function (turn) { ask.call(this, turn, "messages_send", "Send a message", ""); const a = { ...[...this.approvals.values()].at(-1), similar: null, action: { tool: "messages_send", input: { conversationId: "c_omar", body: "The login fix ships on Thursday. Zahraa needs a decision on the icons. Two people are away next week." }, names: { c_omar: { kind: "chat", name: "Omar Haddad" } } } }; this.approvals.set(a.id, a); this.emit({ _tag: "ApprovalUpserted", approval: a }) }`,
  taskwaits: `${ATLAS} const root = db.insertMessage({ conversationId: chat.id, authorId: atlas.id, kind: "system", ref: "automation-run", body: "Weekly summary · Thursday 16:00" }); Object.assign(root, { threadTitle: "Weekly summary" }); db.publish(root);
    db.publish(db.insertMessage({ conversationId: chat.id, authorId: atlas.id, kind: "bot-reply", threadRootId: root.id, body: "The summary of the week is ready. It goes to Product team once you allow it." }));
    const like = { id: "t_waits", botId: atlas.id, conversationId: chat.id, rootId: root.id, replyId: root.id, text: "", approvalId: null, todos: [], done: false, timers: [] }; db.turns.set("t_waits", like); db.requestApproval(like, "command", "Post the weekly summary in Product team", "Its automatic task asks before it writes to a Group")`,
  guests: `for (const b of db.bots.values()) if (b.handle === "coder") db.saveBot({ ...b, guestAccess: "everyone", kind: "everywhere" })`,
  addtext: `document.execCommand("insertText", false, " can you check this?")`,
  widelist: `const e = document.querySelector("[role=separator]"); e?.focus(); e?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }))`,
  // Turned on here, by me.
  pushhere: `localStorage.setItem("nawah.pushFor", "p_ali")`,
}
