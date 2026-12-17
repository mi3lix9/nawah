import type { InboxItem } from "@nawah/contracts"

/**
 * Where an Inbox item opens: its room or chat, from its conversation (mention items carry no Group, so the
 * conversation's own Group and room decide), else its Group. Null when it points nowhere.
 */
export const inboxTarget = (
  item: InboxItem,
  conversation: { readonly groupId: string | null; readonly roomId: string | null } | null,
): string | null => {
  if (item.conversationId && conversation) {
    return conversation.groupId && conversation.roomId
      ? `/g/${conversation.groupId}/r/${conversation.roomId}`
      : `/c/${item.conversationId}`
  }
  return item.groupId ? `/g/${item.groupId}` : null
}
