const NEW_CHAT_REQUESTED = "newChatRequested";

export function requestNewChat(): void {
  window.dispatchEvent(new CustomEvent(NEW_CHAT_REQUESTED));
}

export function onNewChatRequested(listener: () => void): () => void {
  window.addEventListener(NEW_CHAT_REQUESTED, listener);
  return () => window.removeEventListener(NEW_CHAT_REQUESTED, listener);
}
