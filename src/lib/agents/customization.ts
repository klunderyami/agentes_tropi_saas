export type AgentCustomization = { tone: string; objectives: string; instructions: string };
export function normalizeCustomization(value: unknown): AgentCustomization {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const field = (key: string, max: number) => typeof data[key] === 'string' ? data[key].trim().slice(0, max) : '';
  return { tone: field('tone', 200), objectives: field('objectives', 1500), instructions: field('instructions', 2000) };
}
export function boundedHistory(rows: unknown[]): { request: string; response: string }[] {
  return rows.slice(0, 5).reverse().flatMap(row => {
    if (!row || typeof row !== 'object') return [];
    const r = row as { input?: { request?: unknown }; output?: { text?: unknown } };
    if (typeof r.input?.request !== 'string' || typeof r.output?.text !== 'string') return [];
    return [{ request: r.input.request.slice(0, 1000), response: r.output.text.slice(0, 1500) }];
  });
}
