const conversationKey = sessionId => `chat:${sessionId}`;

// KV 읽기나 쓰기가 실패해도 채팅은 계속 진행한다.
export async function loadConversation(kv, sessionId) {
  let history = [];
  try {
    const stored = await kv.get(conversationKey(sessionId));
    if (stored) {
      history = JSON.parse(stored);
      console.log('Loaded conversation history', { messagesCount: history.length });
    }
  } catch (error) {
    console.warn('Failed to load conversation history:', error);
  }
  return history;
}

export async function saveConversation(kv, sessionId, history) {
  try {
    await kv.put(conversationKey(sessionId), JSON.stringify(history));
    console.log('Saved conversation history', { messagesCount: history.length });
  } catch (error) {
    console.warn('Failed to save conversation history:', error);
  }
}
