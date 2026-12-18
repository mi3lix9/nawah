// The phone app's own words (screens, headers, alerts, labels). Shared words live in @nawah/client (`tClient`).
export const mobileEn = {
  // Titles and tabs
  "title.room": "Room",
  "title.message": "Message",
  "title.join": "Join",
  "title.accounts": "Accounts",
  "title.server": "Server",

  // Shared
  "common.mentionsYouLower": "mentions you",
  "common.unreadLower": "unread",
  "badge.bot": "BOT",

  // Home
  "home.new": "New chat, Group or Bot",
  "home.unreadRooms": { one: "{count} unread room", other: "{count} unread rooms" },

  // Inbox
  // Split screens (foldable, tablet)
  "shell.pickChat": "Pick a chat to open it here",
  "shell.pickRoom": "Pick a room to open it here",
  "shell.members": "Members",
  "shell.toggleMembers": "Show or hide members",

  "inbox.item": "{name} {action}: {preview}",
  "inbox.itemUnread": "{name} {action}: {preview}, unread",

  // Me
  "me.accountsLabel": "Accounts. Signed in as {name}",
  "me.accounts": "Accounts",
  "me.switch": "Switch",
  "me.runThis": "Run this on the computer, with T3 running. The code works once, until {time}.",
  "me.botLine": "{state} · Runs on: {machine} · {project}",

  // Accounts, server, sign-in
  "accounts.add": "Add account",
  "server.change": "Change server",
  "server.sub": "Sign in to another Nawah server.",
  "server.address": "Server address",
  "server.checking": "Checking…",
  "server.use": "Use this server",
  "server.useDefault": "Use the default server",
  "auth.server": "Server",
  "auth.customServer": "Custom server",
  "auth.endedFor": "{account}: Your session ended. Sign in again.",

  // New
  "new.groupHint": "A Group is a place to talk. It starts with one room; add rooms and Sections as it grows.",
  "new.createGroupWith": { one: "Create Group with {count}", other: "Create Group with {count}" },
  "new.namePlaceholder": "Atlas",

  // Join
  "join.switchTo": "Switch to {account}",
  "join.signInTo": "Sign in to {host}",
  "join.otherServer": "This invite is for {host}",
  "join.perServer": "Accounts are per server. Use your account there to join.",
  "join.meta": { one: "{count} member · invite expires {date}", other: "{count} members · invite expires {date}" },

  // Bot settings
  "botSettings.deleteTitle": "Delete {name}?",
  "botSettings.thisBot": "this Bot",
  "botSettings.deleteBody": "Its chat and Group memberships go too.",

  // Group
  "invite.aGroup": "a Group",
  "invite.copyLink": "Copy link",
  "invite.copyCode": "Copy code",
  "invite.share": "Share",
  "invite.message": "Join {name} on Nawah: {url}\nInvite code: {code}",
  "settings.tooBig": "That photo is too big, even at 512 px.",
  "settings.members": "MEMBERS",
  "settings.membersCount": "MEMBERS · {count}",

  // Conversation and thread
  "thread.tooLong": "A thread name is at most 120 characters",
  "header.botLine": "{made} · Runs on: {machine} · {project}",
  "header.threadMenu": "Thread menu",
  "header.renameHint": "Rename this thread",
  // Chat screens (slice 2: floating header, composer, Bot threads drawer)
  "header.threads": "Threads",
  "placeholder.botThread": "Message {name}…",
  "body.toBottom": "Go to the newest message",
  "body.toBottomCount": {
    one: "Go to the newest message, {count} below",
    other: "Go to the newest messages, {count} below",
  },
  "body.sayHi": "No messages yet. Say hi",
  "body.botEmpty": "Ask {name} to do something. Each request starts a thread.",
  "threads.of": "{name}'s threads",
  "threads.search": "Search threads",
  "threads.none": "No threads yet",
  "threads.noMatch": "No thread matches “{query}”",
  "threads.pick": "Open a thread from the list, or start a new one.",
  "composer.fullEditor": "Open the full editor",
  "composer.message": "Message",
  "format.strike": "Strikethrough",
  "format.bullet": "Bulleted list",
  "format.numbered": "Numbered list",
  "body.newMessages": "New messages",
  "message.quote": "Reply to {name}: {text}",
  "page.label": "Page: {title}",
  "page.fullScreen": "Open full screen",
  "page.close": "Close page",
  "emoji.keyboard": "Keyboard",
  "emoji.backspace": "Delete",
  "message.byAt": "{name}, {time}",
  "message.hint": "Tap for actions, long press to select",
  "message.thinking": "Thinking…",
  "message.approval": "Approval: {title}, {time}",

  // Settings
  "profile.nameSaved": "Name saved",
  "status.now": "Now",
  "status.custom": "Custom status",
  "computers.list": "Computers",
  "computers.connect": "Connect",
  "chat.mode": "Mode",
  "chat.themeCopied": "Theme JSON copied",
  "chat.notATheme": "That isn't a Nawah theme.",
  "chat.themeApplied": "Theme “{name}” applied",
  "chat.share": "Share",
  "chat.shareNote": "The same JSON works on the web: copy it there, paste it here.",
  "chat.previewAsk": "Lunch at 1?",
  "chat.previewAnswer": "Sounds good 👍",
  "chat.badColors": "Use colors like #2a77c5: 1 accent, up to 4 bubble and 4 wallpaper colors.",
  "chat.accentHex": "Accent hex",
  "chat.bubblesLabel": "My bubbles (1–4 colors; empty: the accent)",
  "chat.bubbleColors": "Bubble colors",
  "chat.wallpaperLabel": "Wallpaper (1–4 colors; empty: none)",
  "chat.wallpaperColors": "Wallpaper colors",
  "chat.wallpaperAngle": "Wallpaper angle",
  "security.othersTitle": "Sign out all other sessions?",
  "security.othersBody": "Every other device signed in to this account is signed out.",
  "security.signOutOthers": "Sign out others",
  "security.sessions": "Sessions",
  "security.sessionsNote": "Signing out a session ends it on that device.",

  // Select messages and Forward (SPEC decision 13)
  "body.select": "Select",
  "body.forward": "Forward",
  "select.count": { one: "{count} selected", other: "{count} selected" },
  "select.cancel": "Cancel selection",
  "select.copy": "Copy",
  "select.delete": "Delete",
  "select.deleteTitle": { one: "Delete {count} message?", other: "Delete {count} messages?" },
  "select.hint": "Tap to select or unselect",
  "forward.title": "Forward",
  "forward.search": "Search Chats and Rooms",
  "forward.showNames": "Show sender names",
  "forward.hideNames": "Hide sender names",
  "forward.senders": "Sender names",
  "forward.none": "No Chats or Rooms found",
  "forward.to": "Forward to {name}",
  "message.forwardedFrom": "Forwarded from {name}",
} as const
