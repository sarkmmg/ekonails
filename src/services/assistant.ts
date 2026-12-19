import {
  AssistantAction,
  AssistantContextSnapshot,
  AssistantMessage,
} from '../types';
import { sanitizeAssistantActions } from '../utils/assistantContext';

export interface AssistantChatResponse {
  reply: string;
  actions: AssistantAction[];
}

export async function sendAssistantMessage(params: {
  message: string;
  history: AssistantMessage[];
  context: AssistantContextSnapshot;
}): Promise<AssistantChatResponse> {
  const { message, history, context } = params;

  const response = await fetch('/api/assistant/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      history: history.slice(-8).map((m) => ({
        role: m.role,
        text: m.text,
      })),
      context,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    reply?: string;
    actions?: unknown;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(
      data.error || 'AI ასისტენტთან დაკავშირება ვერ მოხერხდა. შეამოწმეთ ინტერნეტი და სცადეთ თავიდან.'
    );
  }

  return {
    reply:
      typeof data.reply === 'string' && data.reply.trim()
        ? data.reply.trim()
        : 'პასუხის მიღება ვერ მოხერხდა.',
    actions: sanitizeAssistantActions(data.actions),
  };
}
