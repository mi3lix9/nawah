import { assert, describe, it } from "@effect/vitest"
import { type ActionName, NAWAH_TOOLS, type NawahTool } from "@nawah/contracts"
import { parityIssues, setLocale } from "@nawah/ui/i18n"
import { afterEach } from "vitest"
import { actionAr, actionEn, actionLine, actionWords, phraseText, toolStepWords } from "./actionWords.ts"

const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, "")
const room: ActionName = { kind: "room", name: "general", inside: "Nawah Team" }
const names: Record<string, ActionName | null> = {
  c_1: room,
  c_chat: { kind: "chat", name: "Omar" },
  c_gone: null,
  g_1: { kind: "group", name: "Nawah Team" },
  rm_1: { kind: "room", name: "design", inside: "Nawah Team" },
  s_1: { kind: "section", name: "Work", inside: "Nawah Team" },
  p_1: { kind: "person", name: "Omar Ali", inside: "@omar" },
  r_1: { kind: "role", name: "Ops", inside: "Nawah Team", permissions: ["ManageRooms", "NewFlag"] },
  m_1: { kind: "message", name: "Sara", text: "Lunch at 12?" },
  "@in:m_1": room,
  o_1: { kind: "option", name: "Here" },
  i_1: { kind: "item", name: "Buy milk" },
  t_1: { kind: "tag", name: "bug" },
  a_1: { kind: "automation", name: "Daily", text: "Say hello" },
  md_1: { kind: "file", name: "plan.pdf" },
  "@place": room,
  "@target": { kind: "bot-chat", name: "" },
  "@zone": { kind: "zone", name: "Asia/Riyadh" },
  "@notes": { kind: "group", name: "Nawah Team" },
}
/** The card as text: its title, then what will be written, then each fact. */
const card = (tool: string, input: unknown, of = names) => {
  const { title, text, facts } = actionWords({ tool, input, names: of })
  return [
    plain(phraseText(title)),
    ...(text ? [`${text.label} | ${text.body}`] : []),
    ...facts.map(
      (f) =>
        `${f.label} | ${plain("code" in f.value ? f.value.code : "text" in f.value ? f.value.text : phraseText(f.value))}`,
    ),
  ]
}

/** One call of every tool, and what its card says. */
const CARDS: Record<NawahTool, readonly [unknown, ReadonlyArray<string>]> = {
  nawah_context: [{}, ["Look at where it is"]],
  people_search: [{ query: "x" }, ["Search for people", "query | x"]],
  bots_roster: [{}, ["See which Bots it can ask"]],
  bots_ask: [{ handle: "b" }, ["Ask another Bot", "handle | b"]],
  wake_done: [{ notify: false }, ["Finish its run", "notify | false"]],
  notes_read: [{}, ["Read its notes"]],
  approvals_request: [{ kind: "spend" }, ["Ask you for approval", "kind | spend"]],
  home_list: [{}, ["See the names and last messages of all its chats and Groups"]],
  automations_list: [{}, ["See all its automations, with their instructions"]],
  conversations_get: [{ conversationId: "c_1" }, ["See #general, Nawah Team and who is in it"]],
  messages_list: [{ conversationId: "c_1", beforeSeq: null, limit: 9 }, ["Read messages in #general, Nawah Team"]],
  messages_search: [
    { conversationId: "c_chat", query: "rent", limit: 9 },
    ["Search messages in the chat with Omar", "Searches for | rent"],
  ],
  threads_list: [{ rootMessageId: "m_1" }, ["Read a Thread in #general, Nawah Team", "The Thread | Lunch at 12?"]],
  threads_inConversation: [
    { conversationId: "c_1", closed: true, subscribed: false, before: null, limit: 9 },
    ["See the Threads of #general, Nawah Team", "Closed ones | Yes"],
  ],
  groups_get: [{ groupId: "g_1" }, ["See Nawah Team: its rooms and members"]],
  groups_members: [{ groupId: "g_1" }, ["See the members of Nawah Team"]],
  roles_list: [{ groupId: "g_1" }, ["See the roles of Nawah Team"]],
  messages_send: [
    { conversationId: "c_1", body: "Hello\nall", clientId: "12345678", threadRootId: null, alsoSentToRoom: false },
    ["Post in #general, Nawah Team", "It will say | Hello\nall"],
  ],
  messages_edit: [
    { messageId: "m_1", body: "Lunch at 1" },
    ["Change its message in #general, Nawah Team", "It will say | Lunch at 1", "Now it says | Lunch at 12?"],
  ],
  messages_delete: [
    { messageId: "m_1" },
    ["Delete a message by Sara in #general, Nawah Team", "The message | Lunch at 12?"],
  ],
  messages_react: [
    { messageId: "m_1", emoji: "👍", on: true },
    ["React with 👍 to a message by Sara in #general, Nawah Team", "The message | Lunch at 12?"],
  ],
  pin_message: [
    { messageId: "m_1", notify: true },
    [
      "Pin a message by Sara for everyone in #general, Nawah Team",
      "Tells the members | Yes",
      "The message | Lunch at 12?",
    ],
  ],
  unpin_message: [
    { messageId: "m_1" },
    ["Unpin a message by Sara for everyone in #general, Nawah Team", "The message | Lunch at 12?"],
  ],
  polls_vote: [
    { messageId: "m_1", optionIds: ["o_1", "o_x"] },
    ["Vote in a poll by Sara in #general, Nawah Team", "The message | Lunch at 12?", "Its vote | Here, Unknown (o_x)"],
  ],
  polls_close: [
    { messageId: "m_1" },
    ["Close a poll by Sara in #general, Nawah Team for good", "The message | Lunch at 12?"],
  ],
  todos_mark: [
    { messageId: "m_1", itemId: "i_1", done: false },
    ["Mark Buy milk as not done in #general, Nawah Team", "The message | Lunch at 12?"],
  ],
  threads_rename: [
    { rootMessageId: "m_1", title: "Lunch" },
    ["Rename a Thread in #general, Nawah Team to Lunch", "The Thread | Lunch at 12?"],
  ],
  threads_setTags: [
    { rootMessageId: "m_1", tagIds: ["t_1"] },
    ["Change the tags of a Post in #general, Nawah Team", "The Thread | Lunch at 12?", "Tags | bug"],
  ],
  threads_close: [{ rootMessageId: "m_1" }, ["Close a Thread in #general, Nawah Team", "The Thread | Lunch at 12?"]],
  threads_reopen: [{ rootMessageId: "m_1" }, ["Reopen a Thread in #general, Nawah Team", "The Thread | Lunch at 12?"]],
  groups_update: [{ groupId: "g_1", name: "Crew" }, ["Rename Nawah Team to Crew"]],
  groups_createSection: [{ groupId: "g_1", name: "Ops" }, ["Add the Section Ops to Nawah Team"]],
  groups_updateSection: [{ sectionId: "s_1", name: "Ops" }, ["Rename the Section Work, Nawah Team to Ops"]],
  groups_createRoom: [
    {
      groupId: "g_1",
      name: "secret",
      sectionId: "s_1",
      topic: "Plans",
      kind: "forum",
      private: { roleIds: ["r_1"], memberIds: ["p_1"] },
    },
    [
      "Add the room #secret to Nawah Team",
      "Kind of room | Forum",
      "Section | Work",
      "Topic | Plans",
      "Only for | Ops, Omar Ali",
    ],
  ],
  groups_updateRoom: [
    { roomId: "rm_1", name: "ui", topic: null, icon: null, tags: [{ id: null, name: "new" }] },
    ["Rename #design, Nawah Team to #ui", "Topic | None", "Icon | None", "Tags | new"],
  ],
  groups_createInvite: [
    { groupId: "g_1", expiresInMs: 7 * 86_400_000, maxUses: null },
    ["Make an invite link to Nawah Team", "Works for | 7 days", "Uses | No limit"],
  ],
  groups_removeMember: [{ groupId: "g_1", memberId: "p_1" }, ["Remove Omar Ali (@omar) from Nawah Team"]],
  groups_ban: [
    { groupId: "g_1", memberId: "p_1", reason: "spam" },
    ["Ban Omar Ali (@omar) from Nawah Team", "Reason | spam"],
  ],
  groups_unban: [{ groupId: "g_1", memberId: "p_1" }, ["Lift the ban of Omar Ali (@omar) from Nawah Team"]],
  roles_assign: [
    { groupId: "g_1", memberId: "p_1", roleId: "r_1" },
    ["Give Omar Ali (@omar) the role Ops in Nawah Team", "The role lets them | Add, move and delete Rooms, NewFlag"],
  ],
  roles_unassign: [
    { groupId: "g_1", memberId: "p_1", roleId: "r_1" },
    [
      "Take the role Ops from Omar Ali (@omar) in Nawah Team",
      "The role lets them | Add, move and delete Rooms, NewFlag",
    ],
  ],
  automations_create: [
    {
      name: "Daily hello",
      prompt: "Say hello",
      when: { _tag: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: "09:00" },
      target: "here",
      thread: "continue",
      skipIfNothingNew: true,
      activeHours: { days: [0, 1], start: "09:00", end: "18:00" },
    },
    [
      "Make the automation Daily hello",
      "What it will do | Say hello",
      "When | Daily 9:00",
      "Posts in | #general, Nawah Team",
      "Time zone | Asia/Riyadh",
      "Only between | Sun Mon · 09:00–18:00",
      "Remembers its earlier runs | Yes",
      "Says nothing when there is nothing new | Yes",
    ],
  ],
  automations_cancel: [{ id: "a_1" }, ["Cancel its automation Daily", "What it will do | Say hello"]],
  notes_write: [
    { notes: "plum" },
    ["Write its notes for Nawah Team", "The notes, in place of all it has there now | plum"],
  ],
  avatar_set: [{ color: "#1f7cf2" }, ["Change its avatar", "color | #1f7cf2"]],
  media_upload: [
    { path: "/home/ann/plan.pdf" },
    ["Upload a file from the computer to Nawah", "File | /home/ann/plan.pdf"],
  ],
}

describe("what an Approval of our own tool says", () => {
  afterEach(() => setLocale("en"))

  it("every line is translated", () => assert.deepStrictEqual(parityIssues(actionEn, actionAr), []))
  for (const tool of NAWAH_TOOLS)
    it(tool, () => {
      const [input, says] = CARDS[tool]
      assert.deepStrictEqual(card(tool, input), says)
      setLocale("ar")
      // In Arabic: our words are, and the names stay whole.
      const [title] = card(tool, input)
      assert.match(title!, /[\u0600-\u06ff]/)
      assert.notStrictEqual(title, says[0])
      assert.notMatch(title!, /undefined|\{|\uE000/)
      assert.match(toolStepWords("tool", `Nawah: ${tool}`)!, /[\u0600-\u06ff]/)
    })

  it("everything that changes a post is said: where in it, who sees it, what is attached", () => {
    assert.deepStrictEqual(
      card("messages_send", {
        conversationId: "c_1",
        body: "",
        threadRootId: "m_1",
        replyToId: "m_1",
        alsoSentToRoom: true,
        visibility: "internal",
        post: { title: "Bug", tagIds: ["t_1"] },
        topicId: "t_1",
        linkPreview: null,
        stickers: [{ stickerId: "st_1", start: 0, end: 1 }],
        content: {
          _tag: "media",
          items: [
            { _tag: "upload", mediaId: "md_1" },
            { _tag: "url", url: "https://x.y/z" },
          ],
        },
      }),
      [
        "Post in a Thread in #general, Nawah Team",
        "The Thread | Lunch at 12?",
        "In reply to | Sara: Lunch at 12?",
        "Also shown in the room | Yes",
        "Who sees it | Only members: an internal note",
        "The Post's title | Bug",
        "Tags | bug",
        "Topic | bug",
        "Link preview | None",
        "Attached | plan.pdf",
        "Attached | https://x.y/z",
        "Stickers | 1",
      ],
    )
    const poll = {
      _tag: "poll",
      poll: {
        question: "Where?",
        options: [
          { id: "1", text: "Here" },
          { id: "2", text: "There" },
        ],
        multiple: true,
        anonymous: false,
      },
    }
    assert.include(
      card("messages_send", { conversationId: "c_1", body: "", content: poll }),
      "Poll | Where?\n• Here\n• There",
    )
  })

  it("an argument we have no words for, or of another shape, is shown as it is", () => {
    assert.deepStrictEqual(card("messages_delete", { messageId: "m_1", forGood: true, why: { a: 1 } }).slice(2), [
      "forGood | true",
      'why | {\n  "a": 1\n}',
    ])
    assert.include(card("messages_send", { conversationId: 5, body: ["x"] }), "conversationId | 5")
    assert.include(card("messages_send", { conversationId: 5, body: ["x"] }).join(), '"x"')
    assert.deepStrictEqual(card("messages_teleport", { to: "moon" }), ["Use the tool messages_teleport", "to | moon"])
    for (const input of [null, undefined, "x", 7, [1]]) for (const tool of NAWAH_TOOLS) card(tool, input)
  })

  it("an id that names nothing for me says so, beside the id, and never a wrong name", () => {
    assert.deepStrictEqual(card("messages_send", { conversationId: "c_gone", body: "x" }), [
      "Post in a conversation you can't see, or that doesn't exist",
      "It will say | x",
      "a conversation you can't see, or that doesn't exist | c_gone",
    ])
    assert.deepStrictEqual(card("groups_removeMember", { groupId: "g_9", memberId: "__proto__" }), [
      "Remove someone you can't see, or who doesn't exist from a Group you can't see, or that doesn't exist",
      "someone you can't see, or who doesn't exist | __proto__",
      "a Group you can't see, or that doesn't exist | g_9",
    ])
  })

  it("a name can't reorder the sentence or hide: it is apart, and what hides in it is written out", () => {
    const evil = { ...names, g_1: { kind: "group", name: "Safe\u202Eevil\u2069 {name} \uE0000\uE001" } }
    const { title } = actionWords({ tool: "groups_update", input: { groupId: "g_1", name: "x" }, names: evil })
    assert.deepStrictEqual(title, ["Rename ", { theirs: evil.g_1.name }, " to ", { theirs: "x" }])
    assert.notMatch(phraseText(title), /\u202E/)
    assert.match(phraseText(title), /\[.+\]/)
  })

  it("a step of ours is worded; what only looks like one isn't", () => {
    assert.strictEqual(toolStepWords("tool", "Nawah: groups_updateRoom"), "Change a room")
    for (const [kind, title] of [
      ["command", "Nawah: groups_updateRoom"],
      ["tool", "mcp__nawah__groups_updateRoom"],
      ["tool", "Nawah: something_new"],
    ] as const)
      assert.isNull(toolStepWords(kind, title))
  })

  it("one line for a banner", () => {
    assert.isNull(actionLine({ action: null }))
    assert.strictEqual(
      plain(actionLine({ action: { tool: "groups_update", input: { groupId: "g_1", name: "Crew" }, names } })!),
      "Rename Nawah Team to Crew",
    )
  })
})
