import type { ConnectionId } from "@nawah/contracts"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { SqlClient } from "effect/sql"
import { createHmac, timingSafeEqual } from "node:crypto"
import { now, randomToken, sha256 } from "../util.ts"
import { ConnectionService, type ConnectionRow } from "./ConnectionService.ts"
import { clientIp, fail, jsonBody, refused, sinceParam } from "./http.ts"
import { InboundSettings, visitorSecret } from "./InboundSettings.ts"
import { slidingLimiter } from "./limiter.ts"
import { OutsideInbox } from "./OutsideInbox.ts"

/** Messages one IP may send to web chats: per minute. */
export const WEB_CHAT_LIMIT = { messages: 10, windowMs: 60_000 }

/** Any site may embed the widget: these endpoints carry no cookies of ours, only the visitor's own token. */
const OPEN = { "access-control-allow-origin": "*", "cache-control": "no-store" }

const VisitorToken = Schema.String.check(Schema.isMinLength(20), Schema.isMaxLength(128))

export const WebChatPost = Schema.Struct({
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  name: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(80))),
  /** Left out on the first message: the answer carries a new one to keep. */
  visitor: Schema.optionalKey(VisitorToken),
  /** What they answered when they were asked: the companies (`GET …/bots`) the room's Bots may send their words to. */
  allow: Schema.optionalKey(
    Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))).check(Schema.isMaxLength(20)),
  ),
})

const signature = (secret: string, connectionId: string, id: string) =>
  createHmac("sha256", secret).update(`${connectionId}.${id}`).digest("base64url")

/** A new visitor token for this web chat: a random id and the server's signature over it (`<id>.<sig>`). */
export const issueVisitor = (secret: string, connectionId: string): string => {
  const id = randomToken()
  return `${id}.${signature(secret, connectionId, id)}`
}

/** Was this token issued by this server for this web chat? A token a page made up itself never is. */
export const validVisitor = (secret: string, connectionId: string, token: string): boolean => {
  const dot = token.lastIndexOf(".")
  if (dot <= 0) return false
  const given = Buffer.from(token.slice(dot + 1))
  const expected = Buffer.from(signature(secret, connectionId, token.slice(0, dot)))
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const visitorKey = (token: string) => `visitor:${sha256(token)}`

const webChatConnection = Effect.gen(function* () {
  const { connectionId } = yield* HttpRouter.params
  if (!connectionId) return null
  const c: ConnectionRow | null = yield* (yield* ConnectionService).row(connectionId)
  return c && c.kind === "web-chat" && c.enabled ? c : null
})

/** The Bots that would read a visitor here, and where each sends what it reads (specs/bot-consent/SPEC.md §1). */
const botsOf = (sql: SqlClient.SqlClient, roomId: string) =>
  sql<{ name: string; owner: string; company: string; companyName: string | null }>`
    SELECT a.display_name AS name, o.display_name AS owner, b.ai_company AS company, b.ai_company_name AS company_name
    FROM rooms r JOIN participants p ON p.conversation_id = r.conversation_id JOIN bots b ON b.id = p.member_id
      JOIN accounts a ON a.id = b.id JOIN accounts o ON o.id = b.owner_id
    WHERE r.id = ${roomId} ORDER BY a.display_name, b.id LIMIT 20`.pipe(Effect.orDie)

/** The visitor's messages and the replies that went out to them at or after `since`, oldest first. */
const conversationOf = (sql: SqlClient.SqlClient, connectionId: string, externalId: string, since: number) =>
  sql<{ id: string; from: "visitor" | "team"; text: string; at: number }>`
    SELECT m.id, CASE WHEN m.author_id = oc.id THEN 'visitor' ELSE 'team' END AS from, m.body AS text,
           COALESCE(d.delivered_at, m.created_at) AS at
    FROM outside_contacts oc
    JOIN messages r ON r.author_id = oc.id AND r.thread_root_id IS NULL
    JOIN messages m ON (m.id = r.id OR m.thread_root_id = r.id)
    LEFT JOIN outside_deliveries d ON d.message_id = m.id
    WHERE oc.connection_id = ${connectionId} AND oc.external_id = ${externalId} AND m.deleted_at IS NULL
      AND (m.author_id = oc.id OR d.message_id IS NOT NULL)
      AND COALESCE(d.delivered_at, m.created_at) >= ${since}
    ORDER BY at, m.id LIMIT 200`.pipe(Effect.orDie)

const unknownVisitor = () => fail(401, "Unauthorized", "Unknown visitor: start again without a token", OPEN)

export const WebChatRoutes = Layer.unwrap(
  Effect.sync(() => {
    const perIp = slidingLimiter(WEB_CHAT_LIMIT.messages, WEB_CHAT_LIMIT.windowMs)

    /** `POST /api/chat/:connectionId/messages`: `{ text, name?, visitor? }` → `{ visitor, message }`. */
    const post = Effect.gen(function* () {
      const c = yield* webChatConnection
      if (!c) return HttpServerResponse.empty({ status: 404, headers: OPEN })
      const settings = yield* InboundSettings
      const ip = yield* clientIp(settings.trustProxy)
      if (!perIp.hit(ip, yield* now))
        return fail(429, "RateLimited", "Too many messages, wait a minute", { ...OPEN, "retry-after": "60" })
      const body = yield* jsonBody(WebChatPost)
      if (!body) return fail(400, "Invalid", "Send JSON: { text, name?, visitor? }", OPEN)
      // Only the server makes visitor tokens: a page can't pick one and read someone else's chat.
      const secret = yield* visitorSecret
      if (body.visitor !== undefined && !validVisitor(secret, c.id, body.visitor)) return unknownVisitor()
      const visitor = body.visitor ?? issueVisitor(secret, c.id)
      const externalId = visitorKey(visitor)
      const received = yield* (yield* OutsideInbox)
        .receive(c.id as ConnectionId, {
          externalId,
          address: "Web visitor",
          name: body.name?.trim() || "Web visitor",
          text: body.text,
          threadKey: externalId,
          ...(body.allow ? { allows: body.allow } : {}),
        })
        .pipe(Effect.result)
      if (received._tag === "Failure") return refused(received.failure, "This chat is closed", OPEN)
      const m = received.success.message
      return HttpServerResponse.jsonUnsafe(
        { visitor, message: { id: m.id, from: "visitor", text: m.body, at: m.createdAt } },
        { headers: OPEN },
      )
    })

    /**
     * `GET /api/chat/:connectionId/messages?visitor=&since=`: the visitor's chat at or after `since` (a message at
     * exactly `since` comes again; the widget keeps the ids it has shown).
     */
    const list = Effect.gen(function* () {
      const c = yield* webChatConnection
      if (!c) return HttpServerResponse.empty({ status: 404, headers: OPEN })
      const request = yield* HttpServerRequest.HttpServerRequest
      const token = new URL(request.url, "http://localhost").searchParams.get("visitor") ?? ""
      if (!Schema.is(VisitorToken)(token) || !validVisitor(yield* visitorSecret, c.id, token)) return unknownVisitor()
      const since = yield* sinceParam
      const messages = yield* conversationOf(yield* SqlClient.SqlClient, c.id, visitorKey(token), since)
      return HttpServerResponse.jsonUnsafe({ messages }, { headers: OPEN })
    })

    /** `GET /api/chat/:connectionId/bots`: whom the visitor's words would go to; the box asks them first. */
    const bots = Effect.gen(function* () {
      const c = yield* webChatConnection
      if (!c) return HttpServerResponse.empty({ status: 404, headers: OPEN })
      return HttpServerResponse.jsonUnsafe(
        { bots: yield* botsOf(yield* SqlClient.SqlClient, c.roomId) },
        { headers: OPEN },
      )
    })

    /** `GET /api/chat/:connectionId/widget.js`: a floating chat box for any page (`<script src=… async>`). */
    const widget = Effect.gen(function* () {
      const c = yield* webChatConnection
      if (!c) return HttpServerResponse.empty({ status: 404, headers: OPEN })
      return HttpServerResponse.text(widgetScript(c.id, c.name), {
        contentType: "text/javascript; charset=utf-8",
        headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" },
      })
    })

    return Layer.mergeAll(
      HttpRouter.add("POST", "/api/chat/:connectionId/messages", post),
      HttpRouter.add("GET", "/api/chat/:connectionId/messages", list),
      HttpRouter.add("GET", "/api/chat/:connectionId/bots", bots),
      HttpRouter.add("GET", "/api/chat/:connectionId/widget.js", widget),
    )
  }),
)

/**
 * The embeddable widget: vanilla JS, no dependencies. It keeps the visitor's token in localStorage, posts as
 * text/plain (no CORS preflight) and polls for replies every 4 s while open. Every text goes in with `textContent`.
 */
export const widgetScript = (connectionId: string, title: string): string => `(() => {
  const script = document.currentScript;
  const base = new URL(script ? script.src : location.href).origin;
  const id = ${JSON.stringify(connectionId)};
  const title = ${JSON.stringify(title)};
  const key = "nawah-chat-" + id;
  const store = { get: () => { try { return localStorage.getItem(key); } catch { return null; } },
                  set: (v) => { try { localStorage.setItem(key, v); } catch {} } };
  let visitor = store.get() || null;
  let since = -1;
  let timer = null;
  const seen = new Set();
  // Before the first message: which Bots would read it, and which AI company gets it (GET …/bots).
  const aiKey = key + "-ai";
  let bots = [];
  let answered = null;
  try { answered = JSON.parse(localStorage.getItem(aiKey) || "null"); } catch {}
  const ar = /^ar/i.test(document.documentElement.lang || navigator.language || "");
  const say = ar
    ? { title: "قد يجيبك بوت هنا", line: (b) => b.name + " يعمل على حاسوب " + b.owner + " ويرسل ما تكتبه إلى " + (b.companyName || "شركة ذكاء اصطناعي يختارها " + b.owner) + ".",
        after: "ما أُرسل لا يمكن استرجاعه. إن لم تسمح، يقرأ رسائلك الأشخاص هنا فقط.", allow: "السماح", no: "ليس الآن",
        on: "قد تقرأ البوتات هذه المحادثة", off: "لا تقرأ البوتات هذه المحادثة", change: "تغيير" }
    : { title: "A Bot may answer you here", line: (b) => b.name + " works on " + b.owner + "'s computer and sends what you write to " + (b.companyName || "an AI company chosen by " + b.owner) + ".",
        after: "What was sent can't be called back. If you don't allow it, only the people here read your messages.", allow: "Allow", no: "Not now",
        on: "Bots may read this chat", off: "Bots don't read this chat", change: "Change" };
  const companies = () => [...new Set(bots.map((b) => b.company))];
  const mustAsk = () => companies().some((c) => !answered || !answered.asked.includes(c));
  const el = (tag, style, text) => { const e = document.createElement(tag); e.style.cssText = style; if (text) e.textContent = text; return e; };
  const root = el("div", "position:fixed;right:16px;bottom:16px;z-index:2147483000;font:14px/1.4 system-ui,sans-serif;");
  const button = el("button", "border:0;border-radius:24px;padding:12px 18px;background:#2c7dac;color:#fff;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.2);", "Chat with us");
  const panel = el("div", "display:none;flex-direction:column;width:320px;max-width:calc(100vw - 32px);height:420px;max-height:calc(100vh - 96px);background:#fff;color:#111;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.25);overflow:hidden;margin-bottom:8px;");
  const head = el("div", "padding:12px 14px;background:#2c7dac;color:#fff;font-weight:600;display:flex;justify-content:space-between;align-items:center;", title);
  const close = el("button", "border:0;background:transparent;color:#fff;font-size:18px;cursor:pointer;", "×");
  close.setAttribute("aria-label", "Close");
  head.appendChild(close);
  const list = el("div", "flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:6px;background:#f6f7f9;");
  const form = el("form", "display:flex;gap:6px;padding:8px;border-top:1px solid #e5e7eb;");
  const input = el("input", "flex:1;border:1px solid #d1d5db;border-radius:8px;padding:8px;font:inherit;");
  input.placeholder = "Write a message";
  input.maxLength = 4000;
  const send = el("button", "border:0;border-radius:8px;padding:8px 12px;background:#2c7dac;color:#fff;cursor:pointer;", "Send");
  form.append(input, send);
  const ask = el("div", "display:none;flex-direction:column;gap:8px;padding:12px;border-top:1px solid #e5e7eb;max-height:70%;overflow-y:auto;");
  ask.setAttribute("role", "group");
  ask.dir = ar ? "rtl" : "ltr";
  const foot = el("div", "display:none;gap:6px;justify-content:center;padding:0 8px 6px;font-size:12px;color:#4b5563;");
  foot.dir = ask.dir;
  panel.append(head, list, ask, form, foot);
  /** Resolves once they chose; what they wrote stays in the box meanwhile. */
  const choose = () => new Promise((done) => {
    ask.replaceChildren(el("b", "", say.title), ...bots.map((b) => el("div", "", say.line(b))), el("div", "color:#4b5563;", say.after));
    const row = el("div", "display:flex;gap:8px;");
    const pick = (yes) => () => {
      answered = { asked: companies(), allow: yes ? companies() : [], sent: false };
      try { localStorage.setItem(aiKey, JSON.stringify(answered)); } catch {}
      ask.style.display = "none";
      form.style.display = "flex";
      showFoot();
      done();
    };
    const yes = el("button", "flex:1;border:0;border-radius:8px;padding:10px;background:#2c7dac;color:#fff;font:inherit;cursor:pointer;", say.allow);
    const no = el("button", "flex:1;border:1px solid #6b7280;border-radius:8px;padding:10px;background:#fff;color:#111;font:inherit;cursor:pointer;", say.no);
    yes.type = no.type = "button";
    yes.onclick = pick(true);
    no.onclick = pick(false);
    row.append(yes, no);
    ask.append(row);
    ask.setAttribute("aria-label", say.title);
    ask.style.display = "flex";
    form.style.display = "none";
    yes.focus();
  });
  const showFoot = () => {
    if (!answered || bots.length === 0) { foot.style.display = "none"; return; }
    const change = el("button", "border:0;background:none;padding:0;font:inherit;color:#1f6591;text-decoration:underline;cursor:pointer;", say.change);
    change.type = "button";
    change.onclick = () => choose();
    foot.replaceChildren(el("span", "", answered.allow.length > 0 ? say.on : say.off), change);
    foot.style.display = "flex";
  };
  const loadBots = async () => {
    try {
      const r = await fetch(base + "/api/chat/" + id + "/bots");
      if (r.ok) { bots = (await r.json()).bots; showFoot(); }
    } catch {}
  };
  root.append(panel, button);
  const show = (m) => {
    if (seen.has(m.id)) return;
    seen.add(m.id);
    since = Math.max(since, m.at);
    const mine = m.from === "visitor";
    list.appendChild(el("div", "max-width:80%;padding:8px 10px;border-radius:10px;white-space:pre-wrap;word-wrap:break-word;" +
      (mine ? "align-self:flex-end;background:#2c7dac;color:#fff;" : "align-self:flex-start;background:#fff;border:1px solid #e5e7eb;"), m.text));
    list.scrollTop = list.scrollHeight;
  };
  // A token this server no longer knows (made elsewhere, or before a key change): start over as a new visitor.
  const forget = () => { visitor = null; store.set(""); };
  const poll = async () => {
    if (!visitor) return;
    try {
      const r = await fetch(base + "/api/chat/" + id + "/messages?visitor=" + encodeURIComponent(visitor) + "&since=" + since);
      if (r.status === 401) { forget(); return; }
      if (r.ok) (await r.json()).messages.forEach(show);
    } catch {}
  };
  const open = (on) => {
    panel.style.display = on ? "flex" : "none";
    button.style.display = on ? "none" : "inline-block";
    clearInterval(timer);
    if (on) { since = -1; loadBots(); poll(); timer = setInterval(poll, 4000); input.focus(); }
  };
  button.onclick = () => open(true);
  close.onclick = () => open(false);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    if (mustAsk()) await choose();
    input.value = "";
    try {
      const post = () => fetch(base + "/api/chat/" + id + "/messages", {
        method: "POST", headers: { "content-type": "text/plain" },
        body: JSON.stringify({ text, ...(visitor ? { visitor } : {}), ...(answered ? { allow: answered.allow } : {}) }),
      });
      let r = await post();
      if (r.status === 401 && visitor) { forget(); r = await post(); }
      if (!r.ok) { input.value = text; return; }
      const answer = await r.json();
      if (!visitor) { visitor = answer.visitor; store.set(visitor); }
      show(answer.message);
    } catch { input.value = text; }
  };
  const mount = () => document.body.appendChild(root);
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();
`
