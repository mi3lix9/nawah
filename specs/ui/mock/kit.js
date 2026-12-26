// The kit: state, words, layout, panes, sheets, focus, the message bar. One of each for every area.
// An area adds SCREENS, SHEETS, ACTIONS and, where the shell itself changes, SECOND, BEFORE, AFTER. Nothing wraps render() or sheet().
const Q = new URLSearchParams(window.__Q ?? location.search), root = document.documentElement
const S = {
  tab: Q.get("tab") || "chats", at: "", side: Q.get("side") || "", sheet: Q.get("sheet") || "", hidden: false,
  theme: Q.get("theme") || "system", dir: Q.get("dir") || "ltr", dnd: Q.has("dnd"), status: Q.get("status") || "", push: 1,
  state: Q.get("state") || "", // loading | offline | error | empty: the same four for every screen
  ws: !!Q.get("ws"), fresh: Q.has("fresh"), filter: "All chats", show: Q.get("show") || "All", q: Q.get("q") || "", find: Q.get("find") || "",
  sel: Q.get("sel") ? new Set(Q.get("sel").split(",").map(Number)) : null, pick: Q.get("pick") ? new Set(Q.get("pick").split(",")) : null,
  fold: Q.get("fold") || "", blocked: Q.has("noblock") ? {} : { layla: 1, ...(Q.get("blocked") ? { [Q.get("blocked")]: 1 } : {}) }, gone: { noor: 1, layla: 1 }, feedTab: "Auto", joined: { notes: 1, library: 1, trail: 1, news: 1 },
  ap: {}, seen: {}, mem: {}, hist: [], opener: null, focus: "" }
const SCREENS = {}, SHEETS = {}, ACTIONS = {}, SENT = {}
const SECOND = {}          // SECOND[id] = (L) => ({ html, strip, w }): the list beside a conversation: a Group's Rooms, its settings
const BEFORE = [], AFTER = [] // (L, anim) => void, around every render
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
// ── words ──
const AR = {}
/** Arabic for the interface. The first area to translate a word decides it, so a word is the same everywhere. */
const ar = (o) => { for (const k in o) AR[k] ??= o[k] }
const digits = (s) => String(s).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d])
const time = (s) => (/^\d+:\d\d( [AP]M)?$/.test(s) ? digits(s).replace("PM", "م").replace("AM", "ص") : s)
/** The words to show. "Post|verb": the same English word with another meaning. */
const t = (s) => { s = String(s ?? ""); return S.dir === "rtl" ? AR[s] || (/^[\d:]+( [AP]M)?$/.test(s) ? (s.includes(":") ? time(s) : digits(s)) : s.replace(/\|[a-z]+$/, "")) : s.replace(/\|[a-z]+$/, "") }
const tf = (s, o) => Object.entries(o).reduce((x, [k, v]) => x.replaceAll(`{${k}}`, v), t(s))
const num = (x) => (S.dir === "rtl" ? Number.isFinite(+x) && +x > 999 ? (+x).toLocaleString("ar-EG") : digits(x) : Number.isFinite(+x) && +x > 999 ? (+x).toLocaleString("en") : String(x))
/** both(en, ar) registers a pair and answers the one to show. Words whose Arabic depends on the noun keep their own. */
const OWN_ENDING = new Set("On Off Blocked Paused Color Photo Email Room Home Chat None Writing Stopped Sun Mon Tue Wed Thu Fri Sat Now All Removed Deleted Everyone Change Folder Question Food".split(" "))
const both = (en, a) => { if (!a) return t(en); AR[en] ??= a; return S.dir === "rtl" ? (OWN_ENDING.has(en) ? a : AR[en]) : en }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const attr = (s) => String(s).replace(/&(?!#?\w+;)/g, "&amp;").replace(/"/g, "&quot;")
// ── small pieces ──
const ic = (n, c = "") => { if (!ICONS[n]) (window.__noicon ||= new Set()).add(n); return `<svg class="icon ${MIRRORED.includes(n) ? "mir" : ""} ${c}" viewBox="0 0 24 24" aria-hidden="true">${(ICONS[n] || ICONS.info).map((d) => `<path d="${d}"${n === "send" || n === "play" ? ' fill="currentColor"' : ""}/>`).join("")}</svg>` }
const ib = (icon, label, act, c = "", x = "") => `<button type="button" class="ib ${c}" aria-label="${attr(t(label))}" title="${attr(t(label))}" data-a="${attr(act)}" ${x}>${ic(icon)}</button>`
const badge = (n, quiet) => (n ? `<span class="badge ${quiet ? "q" : ""}">${typeof n === "number" ? (n > 999 ? num(999) + "+" : num(n)) : n}</span>` : "")
const newDot = () => `<i class="newdot" role="img" aria-label="${t("New")}"></i>`
// ── people, Groups, Bots, Channels ──
const C = { me: ["Sami Nasser", "SN", "#1c8274"], hussein: ["Hussein Al-Hakim", "HH", "#2a7cab"], zahraa: ["Zahraa Ali", "ZA", "#c04a68"], mama: ["Mama", "M", "#c74e3f"], hassan: ["Hassan Kareem", "HK", "#6a5fdb"], omar: ["Omar Haddad", "OH", "#b0602a"], layla: ["Layla Mansour", "LM", "#6a5fdb"], noor: ["Noor Saleh", "NS", "#2a7cab"], rami: ["Rami T.", "RT", "#707579"],
  team: ["Studio Team", "ST", "#6a5fdb", "g"], product: ["Product team", "PT", "#2a7cab", "g"], book: ["Book Club", "BC", "#c04a68", "g"], family: ["Nasser Family", "NF", "#1c8274", "g"], trip: ["Weekend trip 🏕️", "WT", "#2a7cab", "g"], hike: ["Hiking Friends", "HF", "#1c8274", "g"], big: ["City Runners", "CR", "#b0602a", "g"], studio: ["Studio", "S", "#2a7cab", "g"],
  atlas: ["Atlas", "🐱", "#eee", "b"], coder: ["Coder", "🦊", "#eee", "b"], notes: ["Design Notes", "DN", "#6a5fdb", "g"], library: ["City Library", "CL", "#1c8274", "g"], trail: ["Trail Walks", "TW", "#b0602a", "g"], news: ["Studio News", "SN", "#c04a68", "g"], weekly: ["Design Weekly", "DW", "#b0602a", "g"] }
const isGroup = (id) => ["team", "product", "book", "family", "trip", "hike", "big", "studio"].includes(id), isBot = (id) => C[id]?.[3] === "b", isPerson = (id) => !!C[id] && !C[id][3]
const nameColor = (id) => NAMES[C[id][2]] || C[id][2]
const nm = (id) => t(C[id][0]), first = (id) => nm(id).split(" ")[0]
const ph = (id, size = "", dot = "", ring = "") => `<span class="ph ${C[id][3] || ""} ${size} ${ring}" style="background:${C[id][2]}" aria-hidden="true">${C[id][1]}${dot ? `<i class="dot ${dot}"></i>` : ""}</span>`
const bot = () => `<span class="tag">${t("Bot")}</span>`
const faces = (ids, size = "xs") => `<span class="faces">${ids.map((x) => ph(x, size)).join("")}</span>`
// A chat's row: id, last message, time, unread, pinned, presence, "@" mentioned or "!" Approval, muted
const CHATS = [["mama", "Dinner on Friday? I'm making kabsa", "7:51 PM", 0, 1, "on"], ["team", "Hussein: @sami can you look at the release notes?", "7:48 PM", 4, 1, "", "@"], ["hussein", "Pushed the fix for the reconnect bug.", "7:46 PM", 1, 0, "on"], ["atlas", "Can I send the summary to Omar?", "7:31 PM", 1, 0, "on", "!"], ["zahraa", "You: See you there 👍", "6:12 PM", 0, 0, "on"], ["product", "Hassan: Lunch at 1? 🍕", "5:40 PM", 2, 0, ""], ["book", "Omar: Chapter 4 is the best one so far", "4:02 PM", 0, 0, ""], ["trip", "Zahraa: I'll bring the tent", "Yesterday", 7, 0, "", "", 1], ["family", "Mama: Photo", "Yesterday", 0, 0, ""], ["omar", "Thanks! Starting on Sunday", "Dec 23", 0, 0, "away"]]
const FRESH = [], chats = () => (S.fresh ? FRESH : CHATS), chatOf = (id) => chats().find((c) => c[0] === id)
// Rooms of the Groups that have several: e icon, n name, u unread, at mentioned, kind, lock, mute, ch a Channel, th Threads [name, unread, muted]
const ROOMS = { team: [["", [{ e: "💬", n: "general", u: 2, at: 1, th: [["Office keys", 0], ["Release day plan", 2]] }, { e: "🎨", n: "design", u: 1, th: [["New icons", 1]] }, { e: "megaphone", n: "news", kind: "Announcements" }]], ["Engineering", [{ e: "🚀", n: "releases" }, { e: "#", n: "bugs" }, { e: "forum", n: "questions", kind: "Forum", u: 1 }, { e: "📮", n: "help-desk" }, { e: "#", n: "budget", lock: 1 }]], ["Channels", [{ e: "megaphone", n: "Studio updates", ch: 1 }]]] }
const hasRooms = (id) => !!ROOMS[id], roomList = (g) => (ROOMS[g] || []).flatMap((s) => s[1]), roomOf = (at) => { const [g, n] = at.split("~")[0].split("/"); return roomList(g).find((r) => r.n === n) }
const emoji = (e) => (ICONS[e] ? ic(e) : e === "#" ? ic("hash") : e)
// ── layout: height first, then width (SPEC §2) ──
const layout = () => { const w = innerWidth, h = innerHeight, short = h < 480
  const size = short ? "short" : w < 600 ? "compact" : w < 840 ? "medium" : w < 1200 ? "expanded" : w < 1600 ? "large" : "xlarge"
  const two = short ? w >= 840 : w >= 640, base = { short: 360, medium: 304, expanded: 330, large: 350, xlarge: 340 }[size]
  const listw = S.lw && (size === "large" || size === "xlarge") ? Math.max(280, Math.min(420, S.lw)) : base
  return { w, h, size, two, listw, sidew: short ? 320 : 360 } }
// ── what needs me: Approvals, mentions, replies ──
const INBOX = [["send", "atlas"], ["mention", "hussein"], ["reply", "zahraa"]]
const waiting = () => (S.fresh ? [] : INBOX.filter(([k]) => (k === "send" ? !S.ap.send : k === "mention" && !S.seen.mention)).map((x) => x[0]))
const need = () => { const w = waiting(), a = w.includes("send"), m = w.includes("mention"); return w.length ? `<button class="need" data-a="open:inbox">${ic("bell")}<span class="grow"><b>${t(w.length > 1 ? "2 things need you" : "1 thing needs you")}</b><br><span class="muted">${[a && t("1 Approval"), m && t("1 mention")].filter(Boolean).join(" · ")}</span></span>${ic("chevronRight")}</button>` : "" }
// ── list header, tabs, the strip of chats beside Rooms ──
const FINDS = { chats: "Search", feed: "Search my Channels", contacts: S.ws ? "Search people|all" : "Search Contacts", settings: "Search settings" }
const search = () => `<label class="search">${ic("search")}<span class="sr">${t(FINDS[S.tab])}</span><input type="text" placeholder="${t(FINDS[S.tab])}" data-search autocomplete="off" value="${esc(S.q)}">${S.q ? ib("close", "Clear the search", "ask:") : S.tab === "chats" && !S.find && !S.fresh && !S.ws ? ib("filter", S.show === "All" ? "Filter" : `${t("Filter")}: ${t(S.show)}`, "sheet:filter", S.show === "All" ? "" : "on") : ""}</label>`
const stack = (L) => `<button class="stack3 ${L.w < 360 || (L.two && L.listw < 340) ? "slim" : ""}" data-a="story:hussein" title="${t("Stories")}" hidden><span class="sr">${t("New Stories from Hussein and Zahraa")}</span>${["hussein", "zahraa", "mama"].map((p, i) => ph(p, "", "", i < 2 ? "ring" : "ring seen")).join("")}</button>`
const listHead = (L) => S.pick ? "" : S.find ? `<header class="lh">${ib("back", "Close search", "findoff")}${search()}</header>` : S.tab === "settings" ? `<header class="lh">${search()}</header>`
  : `<header class="lh"><button class="ib" title="${t("My account")}" data-a="sheet:account"><span class="sr">${t("My account")}${S.dnd ? ", " + t("Do not disturb") : ""}</span>${ph("me", "sm", S.dnd ? "dnd" : "on")}</button>${search()}${S.tab === "chats" && !S.fresh ? stack(L) : ""}${S.tab === "contacts" ? (S.ws ? ib("userPlus", "Invite people", "sheet:invite") : ib("userPlus", "Add a person", "sheet:contact-add")) : ib("compose", "New Chat", "sheet:new")}</header>`
const feedOn = () => !S.ws && (S.feedTab === "Always" || (S.feedTab === "Auto" && (S.fresh ? S.joinedNow === "weekly" : Object.values(S.joined).some(Boolean))))
const tabs = () => { const n = S.state === "loading" || S.state === "error" ? 0 : new Set([...chats().filter((c) => c[3] && !c[7]).map((c) => c[0]), ...waiting().map((k) => (k === "send" ? "atlas" : "team"))]).size
  const all = S.ws ? [["chats", "home", "Home|tab", n], ["contacts", "users", "People", 0], ["settings", "gear", "Settings", 0]] : [["chats", "chat", "Chats", n], ...(feedOn() || S.tab === "feed" ? [["feed", "megaphone", "Feed", 0]] : []), ["contacts", "contacts", "Contacts", 0], ["settings", "gear", "Settings", 0]]
  return `<nav class="tabs" aria-label="${t("Main")}"><div role="tablist" style="display:contents" aria-label="${t("Main")}">${all.map(([k, i, l, c]) => `<button role="tab" aria-selected="${S.tab === k}" data-a="tab:${k}">${ic(i)}<span>${t(l)}</span>${badge(c > 99 ? num(99) + "+" : c)}${c ? `<span class="sr">${t("unread")}</span>` : ""}</button>`).join("")}</div></nav>` }
const strip = () => `<nav class="strip" aria-label="${t("Chats")}">${ib("back", "All chats", "open:")}${chats().slice(0, 9).map(([id, , , n, , d, , mu]) => `<button data-a="open:${id}" title="${nm(id)}" aria-current="${S.at.split("/")[0] === id}"><span class="sr">${nm(id)}${n ? `, ${num(n)} ${t("unread")}` : ""}</span>${ph(id, "sm", d)}<span aria-hidden="true">${badge(n, mu)}</span></button>`).join("")}</nav>`
// ── where things are: one address (S.at), one tab, one side pane ──
/** "team/c-voice": the chat, and a state of its composer to look at. A Group with Rooms opens at general. */
const norm = (v) => { if (/\/start$/.test(v)) { S.fresh = true; v = v.slice(0, -6) } const m = /^(.*?)\/c-(.*)$/.exec(v); let at = m ? m[1] : v; if (m && hasRooms(at)) at += "/general"; return [at, m ? m[2] : null] }
const tabOf = (at) => { const id = at.split("/")[0]; return id === "set" ? "settings" : ["ch", "feed"].includes(id) ? "feed" : SECOND[id] || id === "inbox" ? "chats" : S.tab }
{ const [at, st] = norm(Q.get("at") || ""); S.at = at; S.st0 = st }
const START = { feed: "feed", settings: "set/profile" } // what a tab shows beside its list on two panes
const isPage = (at) => /^(person|inbox|stories|ch|gset|set)\b/.test(at)
const paneOf = (L) => { const [id, sub] = S.at.split("/"); return (SCREENS[S.at] || SCREENS[id] || (C[id] ? SCREENS.chat : SCREENS["start-lost"]))(L, id, sub) }
const listOf = (L) => (SCREENS["tab:" + S.tab] || SCREENS["tab:chats"])(L)
const nothingOpen = () => (SCREENS["none:" + S.tab] || SCREENS["none:chats"])()
/** Colours for the theme, from 70-settings: replaced when that area is loaded. */
let paint = () => {}
const isDark = () => (S.theme === "system" ? matchMedia("(prefers-color-scheme:dark)").matches : S.theme === "dark")
const SPOT = new Map(), spotKey = (e) => (e.closest(".side") ? "side:" + S.side : e.closest(".conv") || e.closest(".page") ? "at:" + S.at : `list:${e.closest("[data-second]") ? S.at.split("/")[0] : S.tab + (S.find ? "?" : "") + (S.tab === "feed" ? S.fd?.feed : "")}`)
// Where focus is, in words that survive a new drawing: which control, and the how-manyeth of its kind
const keyOf = (e) => { if (!e || e === document.body || !e.dataset) return null; const s = e.id ? "#" + CSS.escape(e.id) : Object.entries(e.dataset).filter(([k]) => !["m"].includes(k)).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}="${CSS.escape(v)}"]`).join("") || (e.dataset.m ? `[data-m="${e.dataset.m}"]` : ""); if (!s) return null
  const scope = e.closest("#over") ? "#over " : e.closest(".side") ? ".side " : e.closest(".conv") ? ".conv " : e.closest(".list") ? ".list " : ""; return { s: scope + s, n: $$(scope + s).indexOf(e), c: typeof e.selectionStart === "number" ? e.selectionStart : null, ed: e.isContentEditable } }
const refocus = (k) => { if (!k) return false; const a = $$(k.s).filter((e) => e.offsetParent !== null || e.getClientRects().length), e = a[Math.min(Math.max(k.n, 0), a.length - 1)]; if (!e) return false; e.focus({ preventScroll: true }); if (k.c !== null) try { e.setSelectionRange(k.c, k.c) } catch {} ; if (k.ed) caretEnd(e); return document.activeElement === e }
const caretEnd = (e) => { const s = getSelection(); s.selectAllChildren(e); s.collapseToEnd() }
function render(anim) {
  const L = layout(), was = keyOf(document.activeElement)
  // Beside its list a tab shows its first page; on one pane the list itself is that page
  if (L.two && !S.at && START[S.tab] && !S.find) { S.at = START[S.tab]; S.auto = true } else if (!L.two && S.auto) { S.at = ""; S.auto = false; if (S.side !== "comments") S.side = "" }
  if (S.at === "feed" && !L.two && !S.side) S.at = ""
  root.dataset.theme = isDark() ? "dark" : "light"; root.dir = S.dir; root.lang = S.dir === "rtl" ? "ar" : "en"; root.dataset.size = L.size; root.dataset.listw = L.two && L.listw < 340 ? "slim" : "full"; root.dataset.state = S.state
  root.dataset.panes = L.two ? 2 : 1
  BEFORE.forEach((f) => f(L, anim)); paint()
  $$("#app .scroll").forEach((e) => e._k && SPOT.set(e._k, { y: e.scrollTop, end: e.scrollHeight - e.scrollTop - e.clientHeight < 8, x: $$(".row1,.chips", e).map((c) => c.scrollLeft) }))
  const [id, sub] = S.at.split("/"), full = SCREENS[id]?.full?.(S.at)
  let P = ""
  if (full) P = paneOf(L)
  else {
    const second = !S.find && S.tab === "chats" ? SECOND[id]?.(L) : null, side = S.side && SCREENS["side:" + S.side] ? SCREENS["side:" + S.side](L) : ""
    const home = `<section class="pane list" style="--listw:${L.listw}px" aria-label="${t({ chats: S.ws ? "Home|tab" : "Chats", feed: "Feed", contacts: S.ws ? "People" : "Contacts", settings: "Settings" }[S.tab])}">${S.ws && S.tab === "chats" && !S.find ? "" : listHead(L)}${listOf(L)}${S.pick ? "" : tabs()}</section>`
    const sidePane = (x = "") => `<section class="pane side ${/^(thread|comments|post)$/.test(S.side) ? "talk" : ""} ${L.two ? "" : "enter"}" ${x} aria-label="${t("Beside the chat")}">${side}</section>`
    if (!L.two) P = side ? sidePane() : second && !sub && !(S.ws && id === "team") ? `<section class="pane list enter" data-second>${second.html}</section>` : S.at && !(S.ws && id === "team" && !sub) ? `<section class="pane conv enter" id="conv" tabindex="-1">${paneOf(L)}</section>` : home
    else {
      const covers = side && L.w - L.listw - L.sidew - 32 < 400, tight = side && L.w < 840, wide = L.size === "xlarge"
      const duo = second && !(S.ws && id === "team") ? `<section class="pane list" style="--listw:${L.listw}px" data-second aria-label="${nm(id === "gset" ? "team" : id)}">${second.strip ? `<div class="duo">${strip()}<div class="pane grow">${second.html}</div></div>` : second.html}${tabs()}</section>` : home
      if (tight) P = duo + sidePane(`style="flex:1;margin-inline-start:8px"`)
      else { if (!S.hidden && !(covers && !tight)) P += wide && duo !== home ? home + `<section class="pane list" data-second style="--listw:${second.w || 270}px">${second.html}</section>` : duo
        P += `<section class="pane conv" id="conv" tabindex="-1" aria-label="${t("Conversation")}">${S.at && !(second && !sub && id !== "gset") ? paneOf(L) : nothingOpen()}</section>`
        if (side) P += sidePane(`style="--sidew:${L.sidew}px"`) } } }
  $("#app").innerHTML = `<button class="skip" data-a="skip">${t("Skip to the conversation")}</button><div id="wall"></div><main id="shell" class="${full ? "solo " + (typeof full === "string" ? full : "") : ""}" ${anim ? "data-anim" : ""} style="--sidew:${L.sidew}px">${P}</main><div id="over"></div>`
  AFTER.forEach((f) => f(L, anim))
  $$("#app .scroll").forEach((e) => { const k = (e._k = spotKey(e)), o = SPOT.get(k); if (o && !(e.matches("[data-end]") && (S.toEnd || o.end))) { e.scrollTop = o.y; $$(".row1,.chips", e).forEach((c, i) => (c.scrollLeft = o.x[i] || 0)) } else if (e.matches("[data-end]")) e.scrollTop = 1e6 })
  S.toEnd = false; AFTER.late?.(L); placeToast()
  if (S.sheet) sheet(); else { if (S.focus) { const f = S.focus; S.focus = ""; focusOn(f) || refocus(was) } else if (document.activeElement === document.body && was) refocus(was) || home(); rove() } }
/** Focus never falls to the page: what opened a menu, the chosen row, the editor, or the name of what is on screen. */
const home = () => refocus(S.opener) || focusOn(S.at || S.side ? [".side [data-ed]", ".side h1", ".conv [data-ed]", ".conv h1", "#conv", ".list h1", ".list .ib"] : [".list h1", ".list [aria-current=true]", ".list [data-search]", ".list .row", "[role=tab][aria-selected=true]"])
/** Moves focus to the first of these that is there. A heading or a pane can hold focus without being a stop. */
const focusOn = (list) => { for (const s of [].concat(list)) { const e = typeof s === "string" ? $$(s).find((x) => x.getClientRects().length && !x.disabled) : s; if (!e) continue; if (/^(H1|H2|SECTION|DIV)$/.test(e.tagName) && !e.isContentEditable && !e.hasAttribute("tabindex")) e.tabIndex = -1; e.focus({ preventScroll: true }); if (e.isContentEditable) caretEnd(e); if (document.activeElement === e) return true } return false }
// ── sheets: a bottom sheet on one pane; a popover near what opened it, or a centred card, otherwise ──
let shown = ""
function sheet() {
  const L = layout(), i = S.sheet.indexOf(":"), k = i < 0 ? S.sheet : S.sheet.slice(0, i), arg = i < 0 ? undefined : S.sheet.slice(i + 1), over = $("#over"), old = $(".sheet", over), same = shown === S.sheet && old
  if (k === "search") { S.sheet = ""; return openFind(S.at) }
  const was = keyOf(document.activeElement), pos = same ? [old.scrollTop, ...$$("[data-keep],.row1,.scroll", old).map((e) => [e.scrollTop, e.scrollLeft])] : null
  if (!SHEETS[k]) { (window.__nosheet ||= new Set()).add(k); S.sheet = ""; return }
  const r = SHEETS[k](L, arg); if (!r) { S.sheet = ""; return render() }
  over.className = "open"; over.innerHTML = `<button class="scrim" tabindex="-1" aria-label="${t("Close")}" data-a="close"></button><div class="sheet ${r.whole ? "whole" : r.mid ? "mid" : ""} ${r.win ? "win" : ""} ${same || k === shown.split(":")[0] ? "still" : ""}" role="dialog" aria-modal="true" aria-label="${attr(t(r.title || "Menu"))}" tabindex="-1">${r.html}</div>`
  const s = over.lastChild; $("#shell").inert = true; shown = S.sheet
  if (L.two && !r.mid && !r.whole) { const vis = (e) => { const b = e?.getBoundingClientRect(); return b?.width ? b : null }, b = vis(r.near && $$(r.near).find((e) => e.getBoundingClientRect().width)) || (S.opener && vis($$(S.opener.s)[S.opener.n])) 
    if (!b) s.classList.add("mid"); else { const w = 380; let x = S.dir === "rtl" ? b.right - w : b.left; x = Math.max(12, Math.min(x, L.w - w - 12)); let y = b.bottom + 6; if (y + s.offsetHeight > L.h - 12) y = b.top - s.offsetHeight - 6 < 12 ? L.h - s.offsetHeight - 12 : b.top - s.offsetHeight - 6; s.style.left = x + "px"; s.style.top = Math.max(12, y) + "px" } }
  if (pos) { s.scrollTop = pos[0]; $$("[data-keep],.row1,.scroll", s).forEach((e, j) => pos[j + 1] && ([e.scrollTop, e.scrollLeft] = pos[j + 1])) }
  AFTER.sheet?.forEach((f) => f(L, k)); rove(); placeToast()
  if (!(same && refocus(was))) focusOn(S.focus ? [S.focus] : [$("[data-focus]", s), s].filter(Boolean)); S.focus = "" }
const closeSheet = () => { S.sheet = ""; shown = ""; const o = $("#over"); if (!o) return; o.className = ""; o.innerHTML = ""; const m = $("#shell"); if (m) m.inert = false; placeToast(); if (!refocus(S.opener)) focusOn(["#toast button:not(.x)"]) || home() }
// ── the message bar: what happened, and Undo ──
let bar = null
const say = (text, undo) => { clearTimeout(bar?.t); bar?.e.remove(); const e = document.createElement("div"); e.id = "toast"; e.setAttribute("role", "status"); e.innerHTML = `<span class="grow">${t(text)}</span>${undo ? `<button data-a="undo">${t("Undo")}</button>` : ""}<button class="x" aria-label="${t("Close")}" data-a="hush">${ic("close", "sm")}</button>`; document.body.append(e)
  bar = { e, undo }; const wait = () => { bar.t = setTimeout(() => (e.matches(":hover,:focus-within") ? wait() : hush()), 6000) }; if (!Q.has("toast")) wait(); placeToast() }
const hush = () => { clearTimeout(bar?.t); bar?.e.remove(); bar = null }
/** Above the composer when there is one, else above the tabs; in the middle of the conversation when there are two panes. */
const placeToast = () => { const e = bar?.e; if (!e) return; const f = $(S.sheet ? ".none" : ".conv .foot") || (!layout().two && !S.sheet && $(".side .foot")), c = layout().two && !S.sheet && $(".conv"), tb = !layout().two && !S.sheet && $(".tabs"); const b = c ? c.getBoundingClientRect() : null
  e.classList.toggle("top", !!S.sheet && !layout().two); e.style.setProperty("--toast-up", (f ? innerHeight - f.getBoundingClientRect().top + 4 : tb ? tb.offsetHeight + 12 : 24) + "px"); e.style.setProperty("--toast-x", (b ? b.left + b.width / 2 : innerWidth / 2) + "px") }
// ── going somewhere ──
const openAt = (v, el, back) => { const [at, st] = norm(v), L = layout(), from = S.at
  if (!back && from && from !== at && isPage(from) && !isPage(at)) S.hist.push([from, S.tab]); else if (!v || isPage(at)) S.hist = isPage(at) && isPage(from) && from.split("/")[0] !== at.split("/")[0] ? [...S.hist, [from, S.tab]] : v ? S.hist : []
  S.at = at; S.auto = false; S.side = ""; S.sheet = ""; shown = ""; S.sel = null; if (v) S.tab = tabOf(at); if (at === "team" && S.ws) S.tab = "chats"
  if (st !== null) COMP[at] = { st }
  const c = chatOf(at.split("/")[0]); if (c && !hasRooms(c[0])) c[3] = 0; const rm = roomOf(at); if (rm) { rm.u = rm.at = 0 }
  S.focus = !v ? [`.list [data-a^="open:${CSS.escape(from.split("/")[0])}"]`, ".list [data-search]", "[role=tab][aria-selected=true]"] : L.two && !isPage(at) && !hasRooms(at) ? [".conv [data-focus]", ".conv [data-ed]", ".conv h1", "#conv"] : [".solo [data-focus]", ".solo h1", ".conv [data-focus]", ".conv h1", ".list[data-second] .ib", "#conv"]
  render(true); placeToast() }
const goBack = (fallback = "") => { const h = S.hist.pop(); if (h) { S.tab = h[1]; const keep = [...S.hist]; openAt(h[0], null, 1); S.hist = keep } else openAt(fallback, null, 1) }
const openFind = (scope) => { const L = layout(), id = scope?.split("/")[0]; S.sheet = ""; shown = ""; S.pick = null; S.find = C[id] && !scope.includes("/start") ? scope : "all"; S.q = ""; S.kind = ""; S.was = [S.tab, L.two ? null : S.at, S.side]; S.tab = "chats"; S.hidden = false; if (!L.two || S.at.startsWith("set/")) { if (!L.two) S.at = "" } S.side = L.two ? S.side : ""; S.focus = "[data-search]"; render() }
const closeFind = () => { const w = S.was; S.find = ""; S.q = ""; S.kind = ""; S.was = null; if (w) { S.tab = w[0]; if (w[1]) S.at = w[1]; if (w[2] && !layout().two) S.side = w[2] } S.focus = [`.conv [data-a="sheet:search"]`, ".list [data-search]"]; render() }
const pane = (v) => { const L = layout(), on = S.side === v ? "" : v; if (on && !S.side) S.sideFrom = keyOf(document.activeElement)?.s.startsWith("#over") ? S.opener : keyOf(document.activeElement); S.side = on; if (S.sheet) { S.sheet = ""; shown = "" } S.focus = on ? (/thread|comments|post/.test(on) && L.two ? [".side [data-ed]", ".side h1", ".side .ib"] : [".side h1", ".side .ib"]) : ""; render(true); if (!on) refocus(S.sideFrom) || focusOn([".conv [data-ed]", ".conv h1", "#conv"]) }
function go(a, el) {
  const i = a.indexOf(":"), k = i < 0 ? a : a.slice(0, i), v = i < 0 ? "" : a.slice(i + 1)
  if (el && !el.closest("#over,#toast")) { S.opener = keyOf(el); const f = el.closest(".foot,.over"); if (f || el.closest("[data-ed]")) COMP.where = el.closest(".side") ? "side" : "conv" }
  if (k === "open") openAt(v, el)
  else if (k === "back") goBack(v)
  else if (k === "tab") { const L = layout(); if (S.tab === v && S.at && L.two && !S.auto) { S.at = START[v] || ""; S.side = "" } S.find = ""; S.q = ""; S.pick = null; S.hist = []
    if (S.tab !== v) { S.mem[S.tab] = S.auto ? "" : S.at; S.tab = v; S.side = ""; S.auto = false; S.at = L.two ? S.mem[v] || (START[v] ? "" : isPage(S.at) ? "" : S.at) : "" } S.focus = `[data-a="tab:${v}"]`; render() }
  else if (k === "side") pane(v)
  else if (k === "sheet") { if (v === "search") return openFind(S.at); S.sheet = v; sheet() }
  else if (k === "menu") { S.sheet = "message:" + v; sheet() }
  else if (k === "close") closeSheet()
  else if (k === "hide") { S.hidden = !S.hidden; render() }
  else if (k === "skip") focusOn([".conv h1", "#conv", ".list h1", ".list [data-search]"])
  else if (ACTIONS[k]) { ACTIONS[k](v, el); if (S.sheet && document.activeElement === document.body) focusOn(["#over .sheet"]) }
  else (window.__noact ||= new Set()).add(k) }
Object.assign(ACTIONS, {
  /** say:Words or say:Words:undo. Closes a menu, never a window with more in it. */
  say: (v) => { const u = /:undo$/.test(v); if (S.sheet && !$(".sheet.win")) closeSheet(); say(v.replace(/:undo$/, ""), u && (() => {})) },
  undo: () => { const u = bar?.undo; hush(); u?.(); render(); if (document.activeElement === document.body) home() },
  hush: () => { hush(); home() },
  filter: (v) => { S.filter = v; render() }, theme: (v) => { S.theme = v; render() }, dnd: () => { S.dnd = !S.dnd; S.dndFor = ""; render() },
  status: (v) => { S.status = S.status === v ? "" : v; render() }, push: () => { S.push = S.push ? 0 : 1; render() },
  retry: () => { S.state = "loading"; render(); setTimeout(() => { S.state = ""; render() }, 900) }, state: (v) => { S.state = v; render() },
  ask: (v) => { S.q = v; S.focus = "[data-search]"; render() }, findoff: closeFind,
})
// ── pointer and keyboard ──
addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (b && !b.disabled && b.getAttribute("aria-disabled") !== "true") go(b.dataset.a, b); else if (e.target.matches?.("[data-search]") && !S.find && S.tab === "chats" && !S.fresh) openFind("all") })
addEventListener("input", (e) => { if (!e.target.matches("[data-search]")) return; S.q = e.target.value; if (!S.find && S.tab === "chats") { const q = S.q; openFind("all"); S.q = q } render() })
const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]),a[href],select,input,textarea,summary,[contenteditable=true],[tabindex="0"]'
/** Inside a choice only the chosen one is a Tab stop; arrows move. */
const rove = () => $$("[role=radiogroup],[role=tablist]").forEach((g) => { const a = $$("[role=radio],[role=tab]", g), c = Math.max(0, a.findIndex((e) => e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-selected") === "true")); a.forEach((e, i) => (e.tabIndex = i === c ? 0 : -1)) })
addEventListener("keydown", (e) => { const typing = e.target.matches?.("input,textarea,select,[contenteditable=true]"), key = e.key.toLowerCase()
  if ((e.metaKey || e.ctrlKey) && key === "k") { e.preventDefault(); if (!full()) { closeSheet(); openFind("all") } return }
  if (key === "/" && !typing && !S.sheet && !full()) { e.preventDefault(); return openFind(S.at || "all") }
  if (e.key === "Escape") { if (S.sheet) go("close"); else if (AFTER.escape?.some((f) => f())) return; else if (S.find) closeFind(); else if (S.side) go("side:" + S.side); return }
  if (e.key === "Tab" && S.sheet) { const s = $("#over .sheet"), a = $$(FOCUSABLE, s).filter((x) => x.getClientRects().length), i = a.indexOf(document.activeElement), t0 = $$("#toast button"); if (!a.length || t0.includes(document.activeElement)) return; if (e.shiftKey ? i <= 0 : i === a.length - 1 || i < 0) { e.preventDefault(); a[e.shiftKey ? a.length - 1 : 0].focus() } return }
  const g = e.target.closest?.("[role=radiogroup],[role=tablist]"), step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: S.dir === "rtl" ? -1 : 1, ArrowLeft: S.dir === "rtl" ? 1 : -1 }[e.key]
  if (g && step && e.target.matches("[role=radio],[role=tab]")) { e.preventDefault(); const a = $$("[role=radio],[role=tab]", g).filter((x) => !x.disabled), to = a[(a.indexOf(e.target) + step + a.length) % a.length]; to.focus(); to.click(); return }
  // a menu: up and down move between its rows
  if (S.sheet && step && !typing && /Arrow(Up|Down)/.test(e.key)) { const a = $$("#over .it:is(button,label),#over .row").filter((x) => x.getClientRects().length); if (a.length) { e.preventDefault(); a[(a.indexOf(document.activeElement) + step + a.length) % a.length]?.focus() } }
  if (e.altKey && /Arrow(Up|Down)/.test(e.key)) { const b = e.target.closest?.("[data-moves]")?.querySelector(`[data-mv="${e.key === "ArrowUp" ? "up" : "down"}"]:not([disabled])`); if (b) { e.preventDefault(); b.click() } } })
const full = () => !!SCREENS[S.at.split("/")[0]]?.full?.(S.at)
let lastW = innerWidth; addEventListener("resize", () => { if (innerWidth !== lastW || !document.activeElement?.matches("textarea,input,[contenteditable]")) { lastW = innerWidth; S.sheet && (shown = S.sheet); render() } })
