'use client';
import { useActionState, useState } from 'react';
import { managePublication } from '../publication-actions';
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
    {state.text && <AgentResult text={state.text} org={org}/>}
  </section>;
}

// Render model output as text only: never interpret HTML or executable markup.
function AgentResult({text,org}:{text:string;org:string}) {
  const lines=text.split(/\r?\n/);
  const sections:{title:string;lines:string[]}[]=[{title:'Resultado de la tarea',lines:[]}];
  for(const line of lines){
    const heading=line.match(/^\s*(?:#{1,6}\s+(.+)|\*\*(.+?)\*\*\s*:?\s*)$/);
    if(heading) sections.push({title:(heading[1]??heading[2]).replace(/:$/,''),lines:[]});
    else sections[sections.length-1].lines.push(line);
  }
  const clean=(s:string)=>s.replace(/\*\*/g,'').trim();
  return <article className="space-y-5" aria-label="Resultado del agente">
    <div className="tropi-hero"><p className="tropi-kicker">Tropi Intelligence · Resultado generado</p><h2 className="text-2xl font-bold">Tu estrategia está lista para revisión</h2><p className="text-sm">Borrador generado por IA · No publicado</p></div>
    {sections.filter(s=>s.lines.some(l=>l.trim())).map((section,index)=>{
      const notes=/^(notas|recomendaciones|advertencias|consideraciones)/i.test(section.title);
      const hashtags=/^hashtags/i.test(section.title);
      const blocks:({kind:'text';value:string}|{kind:'table';headers:string[];rows:string[][]})[]=[];
      const cells=(line:string)=>line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(clean);
      for(let i=0;i<section.lines.length;i++){
        const line=section.lines[i];
        if(line.trim().startsWith('|')&&i+1<section.lines.length&&/^\s*\|?[\s:|-]+\|?\s*$/.test(section.lines[i+1])&&section.lines[i+1].includes('-')){
          const headers=cells(line);const rows:string[][]=[];i++;
          while(i+1<section.lines.length&&section.lines[i+1].trim().startsWith('|')){i++;rows.push(cells(section.lines[i]));}
          blocks.push({kind:'table',headers,rows});
        }else if(line.trim())blocks.push({kind:'text',value:clean(line)});
      }
      return <section key={index} className={notes?'rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950 space-y-3':'card space-y-4 p-5'}>
        <h3 className="text-lg font-bold">{notes?'✦ ':''}{section.title}</h3>
        <div className={hashtags?'flex flex-wrap gap-2':'space-y-3'}>{blocks.map((block,j)=>{
          if(block.kind==='text')return <p key={j} className={hashtags?'rounded-full border px-3 py-1 text-sm':'whitespace-pre-wrap break-words text-sm'}>{block.value.replace(/^\*\s+/,'')}</p>;
          const find=(pattern:RegExp)=>block.headers.findIndex(h=>pattern.test(h));
          const cta=find(/llamada a la acci[oó]n|^cta$/i);
          const day=find(/^d[ií]a$/i),copy=find(/^(texto|copy|caption)$/i),visual=find(/concepto visual|idea visual/i),platform=find(/^plataforma$/i);
          if(day>=0&&copy>=0)return <div key={j} className="grid gap-4 xl:grid-cols-2">{block.rows.map((row,k)=><article key={k} className="overflow-hidden rounded-2xl border">
            <div className="bg-indigo-950 p-4 text-white"><p className="text-xs uppercase tracking-widest">{row[platform]??'Publicación'} · Borrador</p><h4 className="text-xl font-bold">{row[day]}</h4></div>
            <div className="space-y-3 p-4"><div className="rounded-xl bg-gradient-to-br from-indigo-100 to-violet-100 p-6 text-indigo-950"><p className="text-xs font-bold uppercase">Concepto visual · no es una imagen generada</p><p className="mt-2 text-lg font-semibold">{row[visual]??'Imagen pendiente'}</p></div><p className="text-xs font-bold uppercase">Ejemplo de publicación</p><p className="whitespace-pre-wrap break-words">{row[copy]}</p>
            <dl className="grid gap-2 sm:grid-cols-2">{block.headers.map((h,n)=>n!==copy&&n!==visual&&n!==day?<div key={n}><dt className="text-xs font-semibold">{h}</dt><dd className="break-words text-sm">{row[n]??'—'}</dd></div>:null)}</dl>{row[copy]?.trim()&&<PublicationTransfer org={org} body={[row[copy],row[cta]].filter(Boolean).join('\n\n')} platform={row[platform]??''}/>}</div>
          </article>)}</div>;
          return <div key={j} className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{block.headers.map((h,n)=><th key={n} className="border-b p-2">{h}</th>)}</tr></thead><tbody>{block.rows.map((row,k)=><tr key={k}>{row.map((v,n)=><td key={n} className="border-b p-2">{v}</td>)}</tr>)}</tbody></table></div>;
        })}</div>
      </section>;
    })}
    <aside className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><strong>Revisión antes de publicar</strong><p>Confirma precios, promociones, disponibilidad, derechos de imágenes y políticas de la plataforma. El contenido generado puede contener errores.</p></aside>
  </article>;
}

function PublicationTransfer({org,body,platform}:{org:string;body:string;platform:string}) {
  const [provider,setProvider]=useState(/instagram/i.test(platform)&&!/facebook/i.test(platform)?'instagram':'facebook');
  const [content,setContent]=useState(body);
  return <form action={managePublication} className="space-y-3 rounded-xl border p-3">
    <input type="hidden" name="org" value={org}/><input type="hidden" name="operation" value="create"/>
    <label className="block text-sm font-semibold">Red de destino<select name="provider" value={provider} onChange={e=>setProvider(e.target.value)} className="mt-1 w-full rounded border p-2"><option value="facebook">Facebook</option><option value="instagram">Instagram</option></select></label>
    <label className="block text-sm font-semibold">Texto para el borrador<textarea name="body" value={content} onChange={e=>setContent(e.target.value)} required maxLength={provider==='instagram'?2200:10000} rows={4} className="mt-1 w-full rounded border p-2"/></label>
    <p className="text-xs">Se guardará como borrador para revisión. No se publicará ni se transferirán imágenes automáticamente. Solo propietarios y administradores pueden crear borradores.</p>
    <button type="submit" disabled={!content.trim()||content.length>(provider==='instagram'?2200:10000)} className="btn-primary w-full justify-center">Enviar a Publicaciones</button>
  </form>;
}
