'use server';
import { executeManualAgent } from '@/lib/agents/orchestrator';
import { revalidatePath } from 'next/cache';

export type RunState = { text?: string; error?: string; runId?: string };
export async function runAgentAction(_previous: RunState, form: FormData): Promise<RunState> {
  try {
    const result = await executeManualAgent(String(form.get('org') ?? ''), String(form.get('agent') ?? ''), String(form.get('request') ?? ''), String(form.get('key') ?? ''), String(form.get('source_run') ?? '') || undefined, String(form.get('conversation') ?? '') || undefined);
    revalidatePath('/workspace');
    return { text: result.text, runId: result.runId };
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return { error: code === 'AI_NOT_CONFIGURED' ? 'El proveedor IA todavía no está configurado.' : code === 'RUN_NOT_AUTHORIZED' ? 'Ejecución no autorizada, duplicada o límite alcanzado.' : 'No se pudo completar la ejecución. Consulta el historial antes de volver a intentar.' };
  }
}
