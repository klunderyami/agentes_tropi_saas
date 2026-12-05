import 'server-only';

export type AgentMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type AgentResult = { text: string; model: string; inputTokens: number | null; outputTokens: number | null };
function tokens(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export async function runWorkersAI(messages: AgentMessage[]): Promise<AgentResult> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_AI_API_TOKEN;
  const model = process.env.CLOUDFLARE_AI_MODEL;
  if (!account || !/^[a-f0-9]{32}$/i.test(account) || !token || !model || !/^@cf\/[a-z0-9_-]+\/[a-z0-9_.-]+$/i.test(model)) {
    throw new Error('AI_NOT_CONFIGURED');
  }
  const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + '/ai/run/' + model, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, max_tokens: 1024, temperature: 0.3 }),
    signal: AbortSignal.timeout(25000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(response.status === 429 ? 'AI_RATE_LIMIT' : 'AI_PROVIDER_ERROR');
  const payload = await response.json();
  const result = payload?.result;
  if (payload?.success !== true || typeof result?.response !== 'string' || !result.response.trim()) {
    throw new Error('AI_INVALID_RESPONSE');
  }
  return { text: result.response, model, inputTokens: tokens(result.usage?.prompt_tokens), outputTokens: tokens(result.usage?.completion_tokens) };
}
