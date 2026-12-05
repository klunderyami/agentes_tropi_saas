'use client';
import { useActionState, useState } from 'react';
import { runAgentAction, type RunState } from './actions';

export function AgentForm({ org, agent, initialKey, sources = [], conversations = [] }: { org: string; agent: string; initialKey: string; sources?: {id:string;label:string}[]; conversations?: {id:string;label:string}[] }) {
  const [key, setKey] = useState(initialKey);
  const [state, action, pending] = useActionState<RunState, FormData>(async (previous, form) => {
    const next = await runAgentAction(previous, form);
    setKey(crypto.randomUUID());
    return next;
  }, {});
  return <section className="card space-y-4 p-6">
    <form action={action} className="space-y-4">
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="agent" value={agent} />
      <input type="hidden" name="key" value={key} />
      <label className="block font-semibold">¿Qué necesitas que haga el agente?
        <textarea name="request" required maxLength={8000} rows={6} disabled={pending} className="mt-2 w-full rounded border p-3" placeholder="Describe tu objetivo y los datos relevantes. No incluyas contraseñas ni secretos." />
      </label>
      {sources.length>0&&<label className="block">Colaborar con otro agente (opcional)
        <select name="source_run" className="mt-2 w-full rounded border p-2"><option value="">Sin colaboración</option>{sources.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select>
      </label>}
      {conversations.length>0&&<label className="block">Conversación de WhatsApp (opcional)
        <select name="conversation" className="mt-2 w-full rounded border p-2"><option value="">Sin conversación</option>{conversations.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <span className="block text-xs">Al seleccionar una conversación autorizas compartir hasta ocho mensajes de texto recientes con el proveedor IA para generar un borrador. No se enviará a WhatsApp.</span>
      </label>}
      <p className="text-sm">La solicitud y el contexto comercial se procesarán mediante el proveedor de IA y quedarán registrados en tu empresa.</p>
      <button disabled={pending} className="rounded bg-brand-green px-5 py-3 text-white disabled:opacity-50">{pending ? 'Procesando…' : 'Ejecutar agente'}</button>
    </form>
    {state.error && <p role="alert" className="rounded bg-amber-50 p-3 text-amber-900">{state.error}</p>}
    {state.text && <article className="space-y-2"><h2 className="font-bold">Resultado</h2><p className="whitespace-pre-wrap break-words">{state.text}</p><p className="text-xs">Revisa la respuesta antes de utilizarla.</p></article>}
  </section>;
}
