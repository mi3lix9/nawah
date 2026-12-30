import { Digest } from "effect/crypto"
import { Effect, Layer } from "effect"
import { SingleRunner } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { AccountDeletion, AccountEraser } from "./accounts/AccountDeletion.ts"
import { ChannelService } from "./channels/ChannelService.ts"
import { Admission } from "./auth/Admission.ts"
import { AuthService } from "./auth/AuthService.ts"
import { EmailCodes } from "./auth/EmailCodes.ts"
import { AutomationOutsideHooks } from "./automations/AutomationOutsideHooks.ts"
import { AutomationScheduler } from "./automations/AutomationScheduler.ts"
import { AutomationService } from "./automations/AutomationService.ts"
import { ApprovalService } from "./bots/ApprovalService.ts"
import { BotEntityLayer } from "./bots/Bot.ts"
import { BotGrants } from "./bots/BotGrants.ts"
import { BotKinds } from "./bots/BotKinds.ts"
import { BotPlaces } from "./bots/BotPlaces.ts"
import { BotRequests } from "./bots/BotRequests.ts"
import { BotMessageHooks } from "./bots/BotHooks.ts"
import { BotService } from "./bots/BotService.ts"
import { BotGates } from "./connections/BotGates.ts"
import { ConnectionService } from "./connections/ConnectionService.ts"
import { EmailSettings } from "./connections/email.ts"
import { InboundSettings, type Inbound } from "./connections/InboundSettings.ts"
import { OutsideHooks } from "./connections/OutsideHooks.ts"
import { OutsideHttp } from "./connections/OutsideHttp.ts"
import { OutsideInbox } from "./connections/OutsideInbox.ts"
import { OutsideOutbox } from "./connections/OutsideOutbox.ts"
import { TelegramPoller } from "./connections/TelegramPoller.ts"
import { ConnectorRegistry } from "./connectors/ConnectorRegistry.ts"
import { ConnectorService } from "./connectors/ConnectorService.ts"
import { BotConsent } from "./consent/BotConsent.ts"
import { ConversationEntityLayer } from "./conversations/Conversation.ts"
import { ConversationService } from "./conversations/ConversationService.ts"
import { ReceiptPruner } from "./conversations/ReceiptPruner.ts"
import { ClusterSql } from "./db/Db.ts"
import { LiveEvents } from "./events/LiveEvents.ts"
import { FolderService } from "./folders/FolderService.ts"
import { BanService } from "./groups/BanService.ts"
import { GroupNotices } from "./groups/GroupNotices.ts"
import { GroupEvents } from "./groups/GroupEvents.ts"
import { GroupDeletion } from "./groups/GroupDeletion.ts"
import { GroupInvites } from "./groups/GroupInvites.ts"
import { GroupPeople } from "./groups/GroupPeople.ts"
import { GroupPurger } from "./groups/GroupPurger.ts"
import { GroupService } from "./groups/GroupService.ts"
import { OverwriteService } from "./groups/OverwriteService.ts"
import { RoleService } from "./groups/RoleService.ts"
import { PhotoStore } from "./groups/PhotoStore.ts"
import { LinkPreviews } from "./links/LinkPreviews.ts"
import { PageMetas } from "./links/PageMetas.ts"
import { MediaService } from "./media/MediaService.ts"
import { MediaStore } from "./media/MediaStore.ts"
import { MediaSweeper } from "./media/MediaSweeper.ts"
import { Remote } from "./media/Remote.ts"
import { InboxService } from "./inbox/InboxService.ts"
import { MessagePruner } from "./messages/MessagePruner.ts"
import { ChatRequests } from "./conversations/ChatRequests.ts"
import { HideService } from "./messages/HideService.ts"
import { MessageSearch } from "./messages/MessageSearch.ts"
import { MessageService } from "./messages/MessageService.ts"
import { PinService } from "./messages/PinService.ts"
import { SearchIndexes } from "./messages/searchIndexes.ts"
import { ThreadService } from "./messages/ThreadService.ts"
import { AccountPhotos } from "./people/AccountPhotos.ts"
import { BlocksService } from "./people/BlocksService.ts"
import { ContactsService } from "./people/ContactsService.ts"
import { Policies } from "./policies/Policies.ts"
import { PrivacySettingsService } from "./people/PrivacySettingsService.ts"
import { PeopleService } from "./people/PeopleService.ts"
import { PersonInvites } from "./people/PersonInvites.ts"
import { ProfileService } from "./people/ProfileService.ts"
import { BotAccess } from "./permissions/BotAccess.ts"
import { GroupPermissions } from "./permissions/GroupPermissions.ts"
import { Privacy } from "./permissions/Privacy.ts"
import { PresenceEntityLayer } from "./presence/Presence.ts"
import { PushLayer } from "./push/layer.ts"
import { PushHttp } from "./push/PushHttp.ts"
import { PushQueue } from "./push/PushQueue.ts"
import { PushWorker } from "./push/PushWorker.ts"
import { type PushKeys, PushKeysRef, PUSH_OFF } from "./push/settings.ts"
import { WordFilter } from "./safety/WordFilter.ts"
import { BanSecret } from "./reports/bans.ts"
import { Decisions } from "./reports/Decisions.ts"
import { ItemVisibility } from "./reports/ItemVisibility.ts"
import { ReportKeeper } from "./reports/ReportKeeper.ts"
import { ReportService } from "./reports/ReportService.ts"
import { ReportSignals } from "./reports/ReportSignals.ts"
import { ReportTeller } from "./reports/ReportTeller.ts"
import { StatusRulesService } from "./status-rules/StatusRulesService.ts"
import { StatusRulesSweeper } from "./status-rules/StatusRulesSweeper.ts"
import { StickerService } from "./stickers/StickerService.ts"
import { StoryPruner } from "./stories/StoryPruner.ts"
import { StoryService } from "./stories/StoryService.ts"
import { NowLines } from "./summaries/NowLines.ts"
import { PrivateMessages } from "./summaries/PrivateMessages.ts"
import { ReadingScheduler, SummaryThreadSweeper } from "./summaries/ReadingScheduler.ts"
import { ReadingService } from "./summaries/ReadingService.ts"
import { SummaryChanges } from "./summaries/SummaryChanges.ts"
import { SummaryEvents } from "./summaries/SummaryEvents.ts"
import { SummaryThreads } from "./summaries/SummaryThreads.ts"
import { T3Hiding } from "./bots/T3Hiding.ts"
import { SummarySettings } from "./summaries/SummarySettings.ts"
import { TeamRunService } from "./teams/TeamRunService.ts"
import { TemplateBots } from "./templates/TemplateBots.ts"
import { TemplateGallery, TemplateGalleryReader } from "./templates/TemplateGallery.ts"
import { TemplateService } from "./templates/TemplateService.ts"
import { type TemplateConfig, TemplateSettings } from "./templates/TemplateSettings.ts"
import { TemplateSharing } from "./templates/TemplateSharing.ts"
import { type OwnerSettings, OwnerSettingsRef, OPEN_SETTINGS } from "./config/ownerSettings.ts"
import { CompanyGroups } from "./workspace/CompanyGroups.ts"
import { Workspace } from "./workspace/Workspace.ts"

/** The cluster: one runner, messages and runners stored in Postgres, on the plain (snake_case) pool. */
type ShardingConfig = NonNullable<NonNullable<Parameters<typeof SingleRunner.layer>[0]>["shardingConfig"]>

const clusterLive = (shardingConfig?: ShardingConfig) =>
  SingleRunner.layer({ shardingConfig }).pipe(
    Layer.provide(Layer.effect(SqlClient.SqlClient, Effect.service(ClusterSql))),
    Layer.provide(Digest.layerWebCrypto),
    Layer.orDie,
  )

/** Nobody is online when the server starts; whoever was is last seen now. */
const PresenceReset = Layer.effectDiscard(
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    Effect.gen(function* () {
      yield* sql`
        UPDATE people SET last_seen_at = ${Date.now()}
        WHERE id IN (SELECT person_id FROM person_status WHERE presence <> 'offline')`
      yield* sql`UPDATE person_status SET presence = 'offline'`
    }),
  ),
)

/**
 * Everything the HTTP layer needs, on top of a database layer (`DbLive` in production,
 * a Testcontainers one in tests).
 */
export const makeAppLayer = <E, R>(
  db: Layer.Layer<SqlClient.SqlClient | ClusterSql, E, R>,
  options?: {
    readonly shardingConfig?: ShardingConfig
    readonly photos?: Layer.Layer<PhotoStore>
    readonly media?: Layer.Layer<MediaStore>
    readonly remote?: Layer.Layer<Remote>
    /** Connections: the network seam for Resend and Telegram (tests stand in for it). */
    readonly outsideHttp?: Layer.Layer<OutsideHttp>
    /** Connections: where a Bot's gates come from (tests set them). */
    readonly botGates?: Layer.Layer<BotGates>
    /** Connections: what a message from outside also starts; default: the `connection` automations. */
    readonly outsideHooks?: Layer.Layer<OutsideHooks>
    /** Email replies go through Resend with this key; null stores them in `email_outbox`. */
    readonly resendApiKey?: string | null
    /** Public inbound endpoints: visitor token key, proxy trust, per-Connection limits; left out keeps the defaults. */
    readonly inbound?: Partial<Inbound>
    /** The public gallery of Bot templates, GitHub's token and the server's admins; left out: none of them. */
    readonly templates?: Partial<TemplateConfig>
    /** What the server owner set; left out, an open server (specs/server-owner/SPEC.md). */
    readonly owner?: OwnerSettings
    /** `NAWAH_BAN_SECRET`: keys the hashes of banned emails; left out, one the database keeps. */
    readonly banSecret?: string | null
    /** Push notifications: the keys (left out, push is off) and the network seam for the push services. */
    readonly push?: PushKeys
    readonly pushHttp?: Layer.Layer<PushHttp>
  },
) => {
  const leaves = Layer.mergeAll(
    LiveEvents.layer,
    InboxService.layer,
    AuthService.layer,
    ConnectorRegistry.layer,
    ApprovalService.layer,
  )
  // Bot summaries (specs/bot-summaries/SPEC.md): settings, what each person sees, and the readings behind it.
  const summaries = ReadingService.layer.pipe(
    Layer.provideMerge(SummaryChanges.layer),
    Layer.provideMerge(Layer.mergeAll(PrivateMessages.layer, NowLines.layer, SummaryThreads.layer)),
    Layer.provideMerge(SummarySettings.layer),
    Layer.provideMerge(SummaryEvents.layer),
  )
  const services = Layer.mergeAll(
    summaries,
    // A ban removes the member through `GroupService`; whoever comes in with an invite joins through it.
    Layer.mergeAll(
      BanService.layer,
      GroupPeople.layer,
      Admission.layer.pipe(Layer.provideMerge(EmailCodes.layer)),
    ).pipe(Layer.provideMerge(GroupService.layer)),
    RoleService.layer,
    OverwriteService.layer,
    CompanyGroups.layer.pipe(Layer.provide(Layer.mergeAll(RoleService.layer, GroupDeletion.layer))),
    GroupInvites.layer,
    GroupDeletion.layer,
    ThreadService.layer,
    PinService.layer,
    ChatRequests.layer.pipe(Layer.provideMerge(HideService.layer)),
    MessageSearch.layer,
    PersonInvites.layer,
    AccountPhotos.layer,
    ProfileService.layer,
    ContactsService.layer,
    BlocksService.layer,
    PrivacySettingsService.layer,
    FolderService.layer,
    BotGrants.layer,
    BotRequests.layer,
    BotPlaces.layer,
    BotKinds.layer,
    T3Hiding.layer,
    BotConsent.layer,
    StoryService.layer,
    TeamRunService.layer,
    // Bot templates: the gallery, sharing, and Bots made from one (specs/bot-model/SPEC.md §3, §4).
    TemplateBots.layer.pipe(
      Layer.provideMerge(Layer.mergeAll(TemplateService.layer, TemplateSharing.layer)),
      Layer.provideMerge(TemplateGallery.layer),
      Layer.provide(Layer.mergeAll(AutomationService.layer, AccountPhotos.layer)),
    ),
    // Replies that leave through a Connection; the Conversation and Bot entities hand them over.
    OutsideOutbox.layer.pipe(Layer.provideMerge(ConnectionService.layer)),
    // Automations: CRUD, runs and their outcomes (specs/bot-platform/SPEC.md §3).
    AutomationService.layer,
    PushLayer,
  ).pipe(
    Layer.provideMerge(MessageService.layer),
    // Posts tell their readers (a new row for the list); needs the Group events and permissions.
    Layer.provideMerge(ChannelService.layer),
    // Link previews keep a page's image as media.
    Layer.provideMerge(LinkPreviews.layer),
    Layer.provideMerge(PageMetas.layer),
    Layer.provideMerge(MediaService.layer),
    Layer.provideMerge(BotService.layer),
    // Asks a person's computer for its projects.
    Layer.provideMerge(ConnectorService.layer),
    // A Group that changes owner moves its sticker packs too.
    Layer.provideMerge(StickerService.layer),
    Layer.provideMerge(GroupEvents.layer),
    // Writes joins, removals and Group changes into a room.
    Layer.provideMerge(GroupNotices.layer),
    // Reads the Group's roles; announces room changes through the conversations.
    Layer.provideMerge(GroupPermissions.layer),
    Layer.provideMerge(ConversationService.layer),
    // Tells people what changed about someone, so it needs `LiveEvents`.
    Layer.provideMerge(PeopleService.layer),
    Layer.provideMerge(leaves),
    // Only need the database, so every service above can ask them.
    Layer.provideMerge(
      BotAccess.layer.pipe(
        Layer.provideMerge(Privacy.layer),
        // The words and links no public place takes; only the owner changes them (specs/safety/FILTER-AND-BLOCK.md).
        Layer.provideMerge(WordFilter.layer),
        // The server owner, the workspace's Group and who may come in (specs/server-owner/SPEC.md).
        Layer.provideMerge(Workspace.layer),
        // Who runs the server and what people agreed to (specs/policies/SPEC.md).
        Layer.provideMerge(Policies.layer),
        // What may notify people is written down with the message (specs/bot-summaries/PUSH.md).
        Layer.provideMerge(PushQueue.layer),
        Layer.provideMerge(Layer.succeed(PushKeysRef, options?.push ?? PUSH_OFF)),
        Layer.provideMerge(Layer.succeed(BanSecret, options?.banSecret ?? null)),
        Layer.provideMerge(Layer.succeed(OwnerSettingsRef, options?.owner ?? OPEN_SETTINGS)),
      ),
    ),
    Layer.provideMerge(options?.photos ?? PhotoStore.layerNone),
    Layer.provideMerge(options?.media ?? MediaStore.layerMemory),
    Layer.provideMerge(options?.remote ?? Remote.layer),
    // Connections: the network, Bot gates and email settings, swappable in tests.
    Layer.provideMerge(
      Layer.mergeAll(
        options?.outsideHttp ?? OutsideHttp.layer,
        options?.pushHttp ?? PushHttp.layer,
        options?.botGates ?? BotGates.layer,
        Layer.succeed(EmailSettings, { resendApiKey: options?.resendApiKey ?? null }),
        Layer.succeed(TemplateSettings, { ...TemplateSettings.defaultValue(), ...options?.templates }),
        Layer.succeed(InboundSettings, { ...InboundSettings.defaultValue(), ...options?.inbound }),
      ),
    ),
    Layer.provideMerge(db),
  )
  // Reports, and who hears of them (specs/safety/REPORTS.md); deciding needs `Sharding`, to stop Bots.
  const reports = ReportService.layer.pipe(
    Layer.provideMerge(Layer.mergeAll(ReportTeller.layer, ItemVisibility.layer)),
    Layer.provideMerge(ReportSignals.layer),
  )
  // The hooks start Bot turns, so they need the cluster's `Sharding`, which the next layer provides.
  return Layer.mergeAll(
    ConversationEntityLayer,
    PresenceEntityLayer,
    BotEntityLayer,
    PresenceReset,
    ReceiptPruner,
    MessagePruner,
    SearchIndexes,
    GroupPurger,
    StoryPruner,
    MediaSweeper,
    StatusRulesSweeper,
    AutomationScheduler,
    TemplateGalleryReader,
    ReadingScheduler,
    SummaryThreadSweeper,
    PushWorker,
    // Stops Bots, so it needs `Sharding` too.
    AccountEraser.pipe(Layer.provideMerge(AccountDeletion.layer)),
    // Tells my Presence entity when my rules change, so it needs the cluster's `Sharding` too.
    StatusRulesService.layer,
    Decisions.layer,
    ReportKeeper,
    // Polls Telegram for Connections, one poller in the cluster.
    TelegramPoller,
  ).pipe(
    // Messages from outside go through the Conversation entity and wake Bots, so they need `Sharding` too.
    // A message from outside also fires `connection` automations (tests may pass `OutsideHooks.layerNoop`).
    Layer.provideMerge(OutsideInbox.layer.pipe(Layer.provide(options?.outsideHooks ?? AutomationOutsideHooks))),
    Layer.provide(BotMessageHooks),
    Layer.provideMerge(clusterLive(options?.shardingConfig)),
    Layer.provideMerge(reports),
    Layer.provideMerge(services),
  )
}
