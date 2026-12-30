# Delete my account

A person can delete their account, in the app and on a web page, and everything about them leaves the server. Google Play and the App Store ask for it (2026-12-30). Builds on [`data-cleanup`](../data-cleanup/SPEC.md).

## 1. What the person does

- **Settings › Account** (also **`/delete-account`**, which works in any browser). The page says what goes and what stays, then asks for the password. There is no waiting period and no undo.
- Signed out, `/delete-account` explains the same, then signs them in with email and password; "Forgot password?" is the existing email code. Someone who may no longer sign in here (taken out of a workspace) deletes with email and password alone.
- Whoever owns Groups or Channels chooses a new owner for each first. They are listed, and nobody is preselected. One with nobody else in it is deleted with the account, and the page names it.
- A server without this (`accountDeletion` missing in `/api/info`) shows no entry, and the web page says to ask whoever runs the server. The page has the look of the server's policies and is linked from them; it names the server's contact when there is one.
- Someone who hasn't agreed to the server's policies yet can delete their account all the same: the page that asks them to agree leads there.

## 2. New owners

- A Channel can be handed over like a Group: by its owner, to any person who subscribes, asked once. The old owner becomes a subscriber.
- The rule is checked in the transaction that deletes, with those Groups and Channels locked. The page only shows it.
- In a workspace its Group is always handed over, also when nobody else is in it: deleting it would delete the server's only Group. Ordinary members just delete themselves.
- What this server doesn't show its owner (Channels while they are off, a Group where nobody else may use the server) can't be asked about. It passes to whoever has the highest role, then to who joined first (`nextOwner`).
- An open server whose owner leaves has none; the setup code makes the next one.

## 3. How it is deleted

1. **One transaction ends the account.** It checks the password and the rule above, ends sessions, devices, invites and computers, takes the person out of every Group and Channel, deletes the `people` row (which takes most tables along) and empties the `accounts` row. Email and @handle are free from then on.
2. **What was still running can't write for them.** Triggers refuse a row that names a person without a `people` row, and wait for the deletion if it is under way, as a foreign key does.
3. **Open apps hear one event**, `PersonChanged` with `deleted: true`, and take the person's messages, reactions and Stories off the screen themselves. Thousands of message events would push everything else out of the queue.
4. **`eraseAccount` removes the rest**, starting at once. Every step looks for its own work, so a round that was cut off is repeated: at the next start and every hour, until the row in `account_deletions` is gone. At most 500 messages or files per transaction; locks in the order conversation, messages, files.

The password is needed even with a valid session. Tries: 10 for one account and 30 from one address in 15 minutes. Neither email nor password is logged.

**Reports, suspended and banned people** ([`safety/REPORTS.md`](../safety/REPORTS.md)): `forgetReportsOf`, in the same transaction. A suspended person can delete their account at once, handing over what they own first; a banned one with email and password on `/delete-account`, and what they own passes on as above, since they can't choose. Neither gets around it: a keyed hash of the email keeps that mailbox from signing up until the suspension or ban ends.

## 4. What happens to everything

A deleted account's id is a random number that names nobody. It stays where somebody else's record needs to say who it was, and shows as "Deleted account": `messages.author_id`, a mention or contact card in what others wrote (`messages.mentions`, `messages.content`, `stories.mentions`), `participants` of 1:1 Chats, `group_members.added_by`, `group_bans.by`, `team_runs.starter_id`, `decisions.by_id`. "At once" is step 1; the rest is step 4.

**Every new text or JSON column gets a line here.** `columns.test.ts` compares this table with the database and fails without one.

| Table | Text and JSON columns | What happens |
|---|---|---|
| `accounts` | id, kind, handle, display_name, avatar_color | **The shell.** `id`, `kind`, `deleted_at` stay; the @handle and colour are emptied, the name is "Deleted account". A check keeps it so |
| `account_deletions` | person_id, handle, display_name | Written at the start, deleted when everything is erased. Holds the old name and @handle until then |
| `people` | id, email, password_hash, pinned_chats, invite_code | Deleted at once |
| `sessions` | token_hash, person_id, id, device | Deleted at once; open sockets close |
| `ws_tickets` | ticket_hash, person_id, session_hash | Go with the session |
| `media_tickets` | ticket_hash, person_id, session_id | Go with the session |
| `push_devices` | id, person_id, session_id, kind, address, address_hash, p256dh, auth | Deleted at once |
| `push_settings` | person_id | Deleted at once |
| `push_deliveries` | device_id, tag, message_id, inbox_item_id, reason, body, message_ids | Theirs deleted at once; waiting ones for others about their messages deleted |
| `push_events` | id, message_id, inbox_item_id | Those of their messages deleted |
| `email_codes` | id, email, purpose, code_hash | Codes for their email deleted at once |
| `person_status` | person_id, presence, custom | Deleted at once |
| `person_rules` | person_id, manual_custom, manual_held_rule, time_zone | Deleted at once |
| `status_rule_groups` | id, person_id, name, emoji, preset_id, rules | Deleted at once |
| `status_places` | id, person_id, name, emoji | Deleted at once |
| `person_place_state` | person_id, place_id, device_id | Deleted at once |
| `contacts` | person_id, contact_id, name | Deleted at once, theirs and others' of them |
| `blocks` | person_id, blocked_id | Deleted at once, theirs and others' of them |
| `close_friends` | owner_id, person_id | Deleted at once, theirs and others' of them |
| `privacy_rules` | person_id, key, base, allow, deny | Theirs deleted at once; their id leaves others' lists |
| `chat_folders` | id, person_id, name, emoji, types, include, exclude, pinned, channels | Deleted at once |
| `chat_levels` | person_id, conversation_id, group_id, level | Deleted at once |
| `chat_mutes` | person_id, conversation_id, group_id | Deleted at once |
| `mute_exceptions` | person_id, conversation_id, group_id, words | Deleted at once |
| `feed_prefs` | person_id, prefs | Deleted at once |
| `summary_choices` | person_id, group_id | Deleted at once |
| `saved_posts` | person_id, message_id | Deleted at once; others' saves of their Comments too |
| `thread_mutes` | root_id, person_id | Deleted at once |
| `message_hides` | member_id, message_id, conversation_id, thread_root_id | Deleted at once |
| `story_settings` | person_id | Deleted at once |
| `stories` | id, owner_kind, owner_id, author_id, content_kind, media_id, text, caption, mentions, audience | Theirs deleted at once. In others': a mention becomes `@deleted_account`, their id leaves the audience (kept in a Story only for them) |
| `story_views` | story_id, person_id, reaction | Deleted at once, with the reaction |
| `story_hidden` | viewer_id, owner_key | Theirs deleted at once; others' choice to hide them deleted |
| `groups` | id, name, owner_id, join_room_id, show_remover | Handed over before; one with nobody else is erased |
| `deleted_groups` | deleted_group_id, decision_id | A Group they had deleted is erased now, not after 30 days |
| `parked_rows` | deleted_group_id, source, data | Their rows in deleted Groups of others deleted; `added_by` of others stays |
| `group_members` | group_id, member_id, role, added_by | Theirs deleted at once. In others' `added_by` the id stays: empty would mean they came by themselves |
| `group_member_roles` | group_id, member_id, role_id | Deleted at once |
| `group_leavers` | group_id, person_id | Deleted at once |
| `group_overwrites` | group_id, scope_kind, scope_id, target_kind, target_id | Those for them deleted |
| `group_bans` | group_id, member_id, by, reason | A ban of them deleted. A ban by them stays with their id, without the reason |
| `invites` | code, group_id, created_by | Deleted at once |
| `group_roles` | id, group_id, name, color | The Group's |
| `sections` | id, group_id, name | The Group's |
| `rooms` | id, group_id, section_id, conversation_id, name, topic, kind, icon, tags | The Group's |
| `channels` | id, conversation_id, name, handle, about, visibility, topics, invite_code | Handed over before; one with nobody else is erased |
| `channel_members` | channel_id, member_id, role, show_in, topics | Deleted at once |
| `channel_links` | channel_id, group_id, section_id, topic_ids, linked_by | The Channel's; `linked_by` emptied |
| `conversations` | id, kind, room_id, group_id, bot_id, pair_key, bot_t3_thread_id, channel_id | A 1:1 Chat stays for the other person, `pair_key` emptied. Chats with others' Bots, unaccepted requests and Chats where both accounts are gone are erased |
| `participants` | conversation_id, member_id | Deleted at once. In a 1:1 Chat the row stays, so the Chat has its second person; read marks and mute emptied |
| `chat_requests` | conversation_id, from_id, to_id | Deleted at once |
| `receipt_log` | conversation_id, member_id, kind | Deleted |
| `thread_reads` | root_id, member_id | Deleted |
| `thread_subscriptions` | root_id, member_id, conversation_id | Deleted |
| `messages` | id, conversation_id, author_id, kind, body, thread_root_id, mentions, bot_turn_id, ref, client_id, thread_title, thread_title_by, reply_to_id, thread_closed_by, forwarded_from, content, forwarded_name, decider_id, tags, story_id, story_reaction, link_url, automation, asked_by, visibility, via, thread_owner, page_images, stickers, media_kind, forwarded_person | Theirs: `author_id` stays, everything they wrote is emptied. Posts of a Channel that lives on: the Channel becomes the author. Notices that name them or quote them: emptied. In others': "Forwarded from", who closed or handles a Thread and who decides emptied; a mention becomes `@deleted_account`; a contact card of them loses name, phone and email |
| `message_media` | message_id, media_id | Theirs deleted |
| `message_pins` | message_id, conversation_id, thread_root_id, member_id, pinned_by | Their pins, and pins of their messages, deleted |
| `reactions` | message_id, member_id, emoji, sticker_id | Theirs, and those on their messages, deleted |
| `poll_votes` | message_id, option_id, member_id | Theirs, and those in their polls, deleted |
| `todo_marks` | message_id, item_id, member_id | Theirs, and those in their lists, deleted |
| `inbox_items` | id, person_id, kind, actor_id, conversation_id, message_id, approval_id, group_id, preview, request_id, notice, case_id | Theirs deleted at once; others' about their messages or by them deleted; the name leaves other previews |
| `email_outbox` | id, connection_id, message_id, to_address, from_address, subject, body, header_message_id, in_reply_to, refs, provider_id | Copies of their messages deleted |
| `link_previews` | url, site_name, title, description, image_media_id | That of a link only their messages had is deleted |
| `media` | id, uploader_id, kind, content_type, name, waveform, storage_key, source_url_hash | Deleted with the stored file. One that others still use stays, `uploader_id` emptied |
| `media_trash` | storage_key | Names of stored files that go in the next round |
| `bots` | id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, runtime_mode, model, chat_mode, guest_access, use_access, chat_access, level_caps, soul, instructions, initiative, gates, notes, role, ask_access, team_limits, kind, home_group_id, template_source, template_package, template_skills, avatar, ai_company, ai_company_name, privacy_url, website_url | Theirs erased. In others' Bots made from their templates the author's name goes |
| `ai_consents` | person_id, bot_id, group_id, company, company_name | Theirs deleted at once; others' answers about their Bots go with the Bots, or by the key that holds their id |
| `bot_status` | bot_id, state, detail | Goes with the Bot |
| `bot_places` | bot_id, group_id, mode, member_mode, limit_mode, reply_in, use_access, instructions, notes | Goes with the Bot |
| `bot_grants` | bot_id, subject_kind, subject_id, level, by | What others' Bots allow them deleted |
| `bot_requests` | id, bot_id, person_id, conversation_id, trigger_message_id, state | Theirs deleted at once |
| `bot_turns` | id, bot_id, conversation_id, trigger_message_id, reply_message_id, t3_thread_id, state, thread_root_id, level, asker_id, connector_id, automation_run_id, team_run_id, runtime_mode, place_instructions, origin, approval_id, contact_id, waiting, request_id, answers, summary_kind, summary_id | Go with their Bots; in others' `asker_id` emptied |
| `approvals` | id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, detail, state, decided_by, questions, answers, reason, similar_rule, action | Go with their Bots; in others' who decided and the answers emptied |
| `approval_rules` | id, bot_id, tool, pattern, created_by, match | Those they made deleted at once |
| `automations` | id, bot_id, name, when_json, prompt, target_json, active_hours, time_zone, thread, created_by, scratch, last_outcome, webhook_secret, t3_thread_id, t3_connector_id, third_party_scratch | Go with their Bots (`created_by` says owner or Bot) |
| `automation_runs` | id, automation_id, bot_id, turn_id, outcome, reason, payload, place_conversation_id, place_thread_root_id, event_key, message_id, conversation_id, summary | Go with their Bots; in others' runs that a message of theirs or their joining woke, text and name emptied |
| `team_runs` | id, conversation_id, root_message_id, starter_id, starter_level, first_bot_id, state, limits, pending, origin, contact_id | `starter_id` stays; a running one stops |
| `team_requests` | id, run_id, asker_bot_id, bot_id, asked_in, parent_id, contact_id, message_id, state, reason, answer_message_id | Bots only |
| `team_steps` | run_id, bot_id, turn_id, asked_by | Bots only |
| `connectors` | id, owner_id, name, t3_version, token_hash, capabilities | Revoked at once, then deleted |
| `connector_links` | code_hash, owner_id | Deleted at once |
| `connections` | id, group_id, room_id, kind, name, hook_key, secret, from_address, handle, last_error, created_by | The Group's; `created_by` emptied |
| `outside_contacts` | id, connection_id, external_id, address, name, ai_companies | People without an account; the key that stands for this owner's AI company leaves `ai_companies` |
| `outside_deliveries` | message_id, connection_id, contact_id | People without an account |
| `outside_threads` | connection_id, thread_key, contact_id, root_message_id | People without an account |
| `bot_templates` | id, author_id, bot_id | Deleted at once, out of the gallery |
| `bot_template_versions` | template_id, digest, package, name, description, category, license, author_name, author_url | Go with the template |
| `bot_template_delistings` | author_id, digest | Deleted at once |
| `template_previews` | person_id, ref, digest, source, package | Theirs, and others' of their templates, deleted at once |
| `template_gallery` | url, index_text, blocklist | The public gallery's |
| `sticker_packs` | id, name, owner_id, group_id, share | Out of the library of everyone at once, name emptied |
| `stickers` | id, pack_id, media_id, format, name, tags, sound_media_id | Stay: sent messages show them |
| `sticker_library` | person_id, pack_id | Theirs, and their packs in others', deleted at once |
| `saved_stickers` | person_id, sticker_id | Deleted at once |
| `readings` | id, conversation_id, group_id, bot_id, state, now_line | Text made from their messages emptied; the room is read again with its next messages |
| `reading_items` | id, reading_id, conversation_id, kind, title, text, people | Those from a reading with their messages, or that name them, deleted |
| `reading_item_sources` | item_id, message_id | Go with the item |
| `private_messages` | id, conversation_id, bot_id, person_id, kind, content, client_id, turn_id | Theirs deleted at once; others' answers made from their messages deleted |
| `private_message_sources` | private_message_id, message_id | Go with the answer |
| `summary_changes` | conversation_id, person_id, private_message_id, group_id | Those for them deleted |
| `summary_threads` | connector_id, t3_thread_id | Go with the computer |
| `policy_agreements` | person_id, version | Deleted at once |
| `filter_words` | id, key, text | The server owner's list, without who added a word |
| `server_state` | owner_id, home_group_id, web_chat_secret, ban_secret, policy_notice | `owner_id` emptied on an open server; a workspace's Group is handed over before |
| `report_cases` | id, kind, target_id, subject_id, author_id, conversation_id, group_id, excerpt, stash | A closed one about them deleted at once. **An open one stays, whole, until it is closed**, then goes within the hour; one marked "the law requires it" as long as it is |
| `reports` | case_id, reporter_id, reason, note, item, earlier | `reporter_id` emptied at once, and the note when the report is closed. What they said leaves `earlier` in reports about others. In an open one about them `item` and `earlier` stay with it |
| `report_files` | case_id, media_id | Go with the report; until then the file stays, `uploader_id` emptied |
| `report_reviewers` | person_id | Deleted at once |
| `withheld` | item_id, by, author_id | Theirs deleted at once |
| `decisions` | id, case_id, subject_id, action, kind, target_id, excerpt, reason, by_id, appeal_text, appeal_reply | Those about them deleted at once, or with the open report. Of what they decided about others `by_id` stays |
| `sanctions` | person_id, kind, decision_id | Deleted at once |
| `banned_emails` | hash | A keyed hash, only while they are suspended or banned. Nobody can read the address from it |
| `parked_channels` | channel_id, decision_id, source, data | Theirs deleted at once; a closed Channel they owned is erased; `linked_by` emptied |

Not in this database: photos of people and Bots (PhotoStore, removed), the tables of Effect Cluster (`cluster_*`: runners and locks; no message of ours is stored there), what a phone or browser keeps (dropped when the app sees that the session ended).

## 5. What stays, and the page says so

- Replies of others, forwards others made of their messages (without the name), and copies others saved.
- Posts of a Channel that was handed over, as the Channel's own.
- Stickers already sent.
- T3 threads on the computer of whoever owns a Bot.

Also: what others, or their Bots, wrote about the person in their own words. A name typed without an @mention can't be told from any other word. An older forward that shows only a name keeps it when a Channel has the same name, or when the person was called something else then.

## 6. API

| | |
|---|---|
| `GET /api/info` | `accountDeletion: true`, from `SAFETY.accountDeletion` (`policies/safety.ts`). `safety` can't stand for it: that also needs reports and a named operator |
| `me.deletionPlan` | `{ handOver, goes }`: Groups and Channels that need a new owner, and those that go too |
| `channels.transferOwnership` | `{ channelId, personId }` → `ChannelRow` |
| `POST /api/account/delete` | `{ password }` with the session, or `{ email, password }` → 204; 401 `WrongPassword` or `Unauthenticated`, 409, 429 |
| `Person.deleted` | false from older servers |
