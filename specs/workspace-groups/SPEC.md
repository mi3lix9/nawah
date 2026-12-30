# A workspace with other Groups

Status: agreed with the owner (2026-12-30) and built; not tried on Android or iOS yet. Changes §1, §5 and §8 of [`server-owner`](../server-owner/SPEC.md). Screens: [`mockups/final.html`](mockups/final.html).

A workspace keeps one **main Group** that everyone in the company is in. People can also have other Groups, when the company allows it. The company's Rooms and a person's Chats each get their own tab.

## 1. Setting

`NAWAH_CREATE_GROUPS` counts in a workspace too (today it is always `off` there).

| Value | In a workspace |
|---|---|
| `off` (workspace default) | Only the main Group. Others are hidden, never deleted, as today |
| `owner` | Only the server owner makes Groups |
| `admins` (new) | The owner and whoever holds Administrator in the main Group |
| `everyone` | Every member |

- With any value but `off`, a member sees every Group they are in. Going back to `off` hides them; allowing again brings them back.
- `admins` on an open server means the server owner, as `NAWAH_CREATE_BOTS=admins` does.
- An older client fails on a value it doesn't know, and with it the whole start. So on the wire `admins` is `createGroups: "owner"` with a new key, `adminsCreateGroups: true`, which defaults to false.

## 2. Groups

- The main Group is still the way in: only its members can be in another Group. An invite to another Group never creates an account or lets an outsider in.
- People join another Group only when someone in it adds or invites them. No list of Groups to find.
- Company admins can't read a Group they aren't in. Settings has a page for them, Company Groups: name, owner, number of people, change the owner, delete.
- Members can leave another Group; nobody leaves the main one by themselves.
- Someone removed from the main Group leaves every other Group in the same transaction, and those Groups' invites stop working. A Group they owned goes to its highest member by role, then the one who joined first; with nobody left it is deleted, restorable by nobody and purged like any deleted Group. A hidden Group (`off`) with nobody else in it is never deleted: it stays as it is.
- Whoever leaves another Group takes all their Bots out of it, so none goes on reading it for them.
- An owner can delete another Group and bring it back, as on an open server.

## 3. Tabs

Company (`/company`), Chats, Feed (only with Channels on), People, Settings, in reading order: in Arabic the company is first from the right.

| Tab | Holds | Mark on it |
|---|---|---|
| Company: its logo and name, cut when long (on iPhone a home icon: the system's bar takes no picture) | Catch up, then the main Group's Sections and Rooms | `@` when mentioned in a Room, else a dot for unread |
| Chats | The Chats tab of an open server, unchanged: people, Bots, other Groups, Folders, pins, Stories when on | Unread conversations, without the main Group |

- The app opens on the last tab used on this device, the first time on Company.
- With Groups `off` the tabs are the same and Chats has people and Bots.
- On a computer the tabs stay at the bottom of the list. Switching tabs doesn't close the open conversation.

## 4. Catch up

A row of circles at the top of the Company tab, like the story row. First Catch up, which plays all; then one circle for each conversation with something new, latest first.

- **In it:** unread Chats, Bot chats and other Groups, and Rooms where I'm mentioned. Not other unread Rooms: those are bold in the list. What is muted, or set to tell me less, counts as it does in the app's badges (`countsUnread`).
- **Not in the Chats tab:** new messages are first there already, and that place is for Stories. So messages and Stories never share a row.
- Nothing new: no row. Scrolled down: the row folds into the header, as the story row does.
- **The viewer:** one page per conversation, a bar on top for each. It shows the unread messages, a reply box, Keep unread and Next. It never moves on by itself.
- **Read:** Next, or a reply, marks that conversation as read. Keep unread, or closing, doesn't.
- Another Group is one circle and a page for each of its unread Rooms. Starting from one circle goes on through all the others.
- Keyboard: arrows to move (forward is Next, so it marks as read), Escape closes. Every action has a button; swiping is an extra.
- It ends with "You're all caught up" and how many were kept unread.

## 5. Where it lands in the code

| Part | Change |
|---|---|
| `config/ownerSettings.ts`, `contracts/server.ts` | Stop forcing `off`; add `admins` |
| `workspace/Workspace.ts` | `groupShown` and `mine` follow the setting. Most services ask these two, so they follow |
| `groups/GroupService.ts` | `leave` and `dropMember` treat the main Group and the others apart |
| `groups/GroupDeletion.ts` | Restore works in a workspace for the others |
| `client/workspace.ts` | `workspaceChats` and `homeUnread` split into the two tabs |
| `apps/one` `shell/` | `tabs.ts`, `HomeList.tsx` (back to one kind of list), a Company list, Catch up |

## 6. Must be tested

- `off` behaves as today, for a workspace that already hides Groups.
- An outsider with an invite to another Group can't sign up or in.
- An admin outside a Group can't read it by any call, search, file link or Bot tool.
- Removing someone from the company takes them out of every Group at once, their Bots too.
- Keep unread leaves the count as it was, on every device.
