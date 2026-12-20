import type { ConnectionId } from "@nawah/contracts"
import { Effect, Layer, Option, Ref, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { SqlClient } from "effect/sql"
import { now, randomToken, sha256 } from "../util.ts"
import { ConnectionService, type ConnectionRow } from "./ConnectionService.ts"
import { fail, jsonBody, sinceParam } from "./http.ts"
import { OutsideInbox } from "./OutsideInbox.ts"

/** Messages one IP may send to web chats: per minute. */
export const WEB_CHAT_LIMIT = { messages: 10, windowMs: 60_000 }

/** Any site may embed the widget: these endpoints carry no cookies of ours, only the visitor's own token. */
const OPEN = { "access-control-allow-origin": "*", "cache-control": "no-store" }

const VisitorToken = Schema.String.check(Schema.isMinLength(20), Schema.isMaxLength(100))

export const WebChatPost = Schema.Struct({
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  name: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(80))),
  /** Left out on the first message: the answer carries a new one to keep. */
  visitor: Schema.optionalKey(VisitorToken),
})

const visitorKey = (token: string) => `visitor:${sha256(token)}`

const webChatConnection = Effect.gen(function* () {
  const { connectionId } = yield* HttpRouter.params
  if (!connectionId) return null
  const c: ConnectionRow | null = yield* (yield* ConnectionService).row(connectionId)
  return c && c.kind === "web-chat" && c.enabled ? c : null
})

/** The visitor's messages and the replies that went out to them, oldest first. */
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
      AND COALESCE(d.delivered_at, m.created_at) > ${since}
    ORDER BY at, m.id LIMIT 200`.pipe(Effect.orDie)

export const WebChatRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const windows = yield* Ref.make(new Map<string, ReadonlyArray<number>>())

    /** Sliding window per IP: true when one more message fits. */
    const allow = (ip: string) =>
      Effect.flatMap(now, (t) =>
        Ref.modify(windows, (m) => {
          const recent = (m.get(ip) ?? []).filter((s) => t - s < WEB_CHAT_LIMIT.windowMs)
          const ok = recent.length < WEB_CHAT_LIMIT.messages
          const next = new Map(m)
          next.set(ip, ok ? [...recent, t] : recent)
          return [ok, next] as const
        }),
      )

    /** `POST /api/chat/:connectionId/messages`: `{ text, name?, visitor? }` → `{ visitor, message }`. */
    const post = Effect.gen(function* () {
      const c = yield* webChatConnection
      if (!c) return HttpServerResponse.empty({ status: 404, headers: OPEN })
      const request = yield* HttpServerRequest.HttpServerRequest
      const ip = Option.getOrElse(request.remoteAddress, () => "unknown")
      if (!(yield* allow(ip)))
        return fail(429, "RateLimited", "Too many messages, wait a minute", { ...OPEN, "retry-after": "60" })
      const body = yield* jsonBody(WebChatPost)
      if (!body) return fail(400, "Invalid", "Send JSON: { text, name?, visitor? }", OPEN)
      const visitor = body.visitor ?? randomToken()
      const externalId = visitorKey(visitor)
      const received = yield* (yield* OutsideInbox)
        .receive(c.id as ConnectionId, {
          externalId,
          address: "Web visitor",
          name: body.name?.trim() || "Web visitor",
          text: body.text,
          threadKey: externalId,
        })
        .pipe(Effect.option)
      if (received._tag === "None") return fail(409, "Invalid", "This chat is closed", OPEN)
      const m = received.value.message
      return HttpServerResponse.jsonUnsafe(
        { visitor, message: { id: m.id, from: "visitor", text: m.body, at: m.createdAt } },
        { headers: OPEN },
      )
    })

    /** `GET /api/chat/:connectionId/messages?visitor=&since=`: the visitor's chat since then. */
    const list = Effect.gen(function* () {
      const c = yield* webChatConnection
      if (!c) return HttpServerResponse.empty({ status: 404, headers: OPEN })
      const request = yield* HttpServerRequest.HttpServerRequest
      const token = new URL(request.url, "http://localhost").searchParams.get("visitor") ?? ""
      if (!Schema.is(VisitorToken)(token)) return HttpServerResponse.jsonUnsafe({ messages: [] }, { headers: OPEN })
      const since = yield* sinceParam
      const messages = yield* conversationOf(yield* SqlClient.SqlClient, c.id, visitorKey(token), since)
      return HttpServerResponse.jsonUnsafe({ messages }, { headers: OPEN })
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
  let visitor = store.get();
  let since = -1;
  let timer = null;
  const seen = new Set();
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
  panel.append(head, list, form);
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
  const poll = async () => {
    if (!visitor) return;
    try {
      const r = await fetch(base + "/api/chat/" + id + "/messages?visitor=" + encodeURIComponent(visitor) + "&since=" + since);
      if (r.ok) (await r.json()).messages.forEach(show);
    } catch {}
  };
  const open = (on) => {
    panel.style.display = on ? "flex" : "none";
    button.style.display = on ? "none" : "inline-block";
    clearInterval(timer);
    if (on) { since = -1; poll(); timer = setInterval(poll, 4000); input.focus(); }
  };
  button.onclick = () => open(true);
  close.onclick = () => open(false);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try {
      const r = await fetch(base + "/api/chat/" + id + "/messages", {
        method: "POST", headers: { "content-type": "text/plain" },
        body: JSON.stringify(visitor ? { text, visitor } : { text }),
      });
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
