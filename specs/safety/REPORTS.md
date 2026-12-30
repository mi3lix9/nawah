# Reports, suspensions and appeals

Both stores want people to be able to report what breaks the rules, and somebody who acts on it. This is that. The policy texts (`packages/contracts/src/policies`) promise what is written here.

## 1. Who answers

The **server's owner**, and the **trusted people** they choose (Settings › Server › Reports). A server without an owner has nobody to answer, so the app shows no Report button there (`reports.status` says `open: false`; `reports.changes` tells an app to ask again) and `/api/info` doesn't say `safety`. A server with policies (`NAWAH_OPERATOR`) asks for an owner, like one with `NAWAH_SETUP_CODE`.

| | Owner | Trusted person | Moderator of a Group (`ManageMessages`) |
|---|---|---|---|
| Sees | every report | every report but those about themselves | reports about messages in their Group, never about their own, never a child report |
| Who reported, and their notes | yes, except about themselves | yes | no |
| Can | everything below | everything, but not on a report about the owner; never suspend or ban the owner | delete the message, or dismiss for their Group |

A moderator's answer doesn't close the report for the owner. A child report stays with the owner and trusted people: as few people as possible should see such a picture.

## 2. Reporting

- **What:** a message (also a Bot's reply or page, a Post, a Comment, a Thread reply), a person, Group, Channel, Story, sticker or Bot. Only what the person can see now.
- **The sheet** shows what is sent, made by the server (`reports.preview`): the item and, for a message, up to 5 earlier ones of the same place that the reporter can read, as words only. They can be left out. Nothing else of the chat is opened to anyone.
- **The copy** is taken at that moment. Files aren't copied: `report_files` names them, and `unusedMedia` counts that as a use. A profile, Group, Channel or Bot photo is overwritten in its store, so its bytes are copied.
- **The reporter** no longer sees the item (messages, Posts, Stories, stickers) and hears the result in the Inbox.
- **The reported person** learns nothing: no event, count or time. An unsigned Post is reported as the Channel's; only the owner and trusted people see who wrote it.
- **Limits:** 20 a day, and 10 more for a child in danger. One open report per person and item.

## 3. Hiding while it waits

| | Hidden after |
|---|---|
| Posts and Comments of any Channel, Stories | reports by 3 people |
| Any message, Story or sticker | one report that a child is in danger |
| Person, Group, Channel, Bot | never; a child report puts it at the top of the list |

Hidden means for everyone but its author, Bots too, and its files with it. The owner and trusted people read the copy. An account younger than a day doesn't count towards the 3. Someone with 3 reports marked as made up in the last 90 days hides nothing, but their reports still arrive. Dismissing shows the item again.

## 4. Deciding

`dismiss` (optionally "this report was made up"), `delete` the item, `suspend` (1, 7, 30 days), `ban`, `close` a Group or Channel, `remove-bot`. Suspending and banning can delete the item too. Every one takes a reason, which the affected person reads, and is kept with who made it and when. The affected person is never told who decided.

- The affected person is the author; for a Bot and what it writes its owner; for a Group or Channel its owner.
- **A child report:** a guide says to keep the evidence, not to share it, and whom to tell (`NAWAH_CHILD_SAFETY_AUTHORITY`). Pictures are covered until opened. The affected person gets a neutral text, not the reason, since telling could endanger someone.
- The owner and trusted people can suspend or ban from a person's profile too, without a report.

## 5. Suspended and banned

One table, `sanctions`, asked in one place, `Workspace`:

- **Banned** counts as not on this server (`Workspace.isMember`), so whatever stops for someone removed from a workspace stops here: sessions, sockets, computers, Bots, automations, push, search. Sign-in answers 403 with the reason and lets them appeal (`POST /api/auth/appeal`, email and password). Their Channels are put away, their Posts, Comments and Stories hidden. `banned_emails` keeps an HMAC of the address (`bob+2@` as `bob@`), keyed with `NAWAH_BAN_SECRET` or one the database keeps, and sign-up refuses it.
- **Suspended** (`Workspace.mayAct`): the socket refuses every call that isn't on the list of calls that only read (`READING` in contracts); a call nobody listed is refused. Uploads ask the same. Their Bots take no turn, whoever asks, and have no tools; their automations wait. It ends by itself. They can still read, block, report, appeal and manage their sessions.

## 6. Results and the appeal

The affected person can appeal each decision once, within 30 days, in the app or, banned, at sign-in. It shows on the Reports screen, due in 14 days. The answer is final. Accepting undoes what can be undone: a deleted message, Story or sticker comes back, a suspension or ban ends, a closed Group or Channel opens again. A removed Bot can't come back; the screen says so before and after.

## 7. Telling

A new report, a report that becomes a child report, an appeal, and one reminder for a report still open after 20 hours reach the owner and trusted people: Inbox, notification, and an email when the server sends email. None of them says what was reported.

An Inbox item of this kind is a `mention` with `notice` set, so an older app still reads the list.

## 8. How long

A closed report goes 90 days after it closed, with its copies and files, unless marked "Keep, the law requires it" or an appeal waits (`ReportKeeper`, hourly). A closed Channel is erased then; a closed Group too. The decisions themselves (what, why, when) stay with the account, as the policy says.

## 9. When an account is deleted

`forgetReportsOf(personId)` (`apps/server/src/reports/forget.ts`), in the transaction that ends the account. Their name leaves the reports they sent. An open report about them stays with its evidence until it is closed, then goes within the hour; closed ones and decisions about them go at once. `banned_emails` gets the hash while a suspension or ban runs. Table by table: [`account-deletion`](../account-deletion/SPEC.md) §4.

## 10. Data (0077)

`report_cases` (one per item while open), `reports`, `report_files`, `withheld` (hidden ids), `decisions`, `sanctions`, `banned_emails`, `report_reviewers`, `parked_channels`, `inbox_items.notice`.
