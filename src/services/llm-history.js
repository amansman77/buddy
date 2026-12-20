const INSERT_HISTORY = 'INSERT INTO llm_history (id, request_id, timestamp, system_prompt, user_message, response_content, response_length, conversation_length, practice_info, error_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

/**
 * 운영용 D1 기록 실패는 채팅 응답에 영향을 주지 않는다.
 * 실패한 요청은 프롬프트와 응답을 비우고 대화 길이를 0으로 기록한다.
 */
export async function saveLlmHistory(db, body, { result, error }) {
  try {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
    const timestamp = new Date().toISOString();
    await db.prepare(INSERT_HISTORY).bind(
      requestId,
      requestId,
      timestamp,
      result ? result.systemPrompt : null,
      body.message,
      result ? result.aiResponse : null,
      result ? result.aiResponse.length : 0,
      result ? result.conversationHistory.length : 0,
      body.practice ? JSON.stringify(body.practice) : null,
      result ? null : error.message,
    ).run();

    if (result) {
      console.log('Saved LLM history to D1:', { requestId, service: result.service });
    } else {
      console.log('Saved error LLM history to D1:', { requestId });
    }
  } catch (historyError) {
    const message = result
      ? 'Failed to save LLM history to D1:'
      : 'Failed to save error LLM history to D1:';
    console.warn(message, historyError);
  }
}
