export let pendingConversationId: string | null = null;

/** Switch the main 砚思 workspace directly to a saved conversation without opening the side dock. */
export function requestOpenConversation(conversationId: string): void {
  pendingConversationId = conversationId;
  window.dispatchEvent(
    new CustomEvent('yansi-open-conversation', { detail: { conversationId } }),
  );
}

export function clearPendingConversation() { pendingConversationId = null; }
