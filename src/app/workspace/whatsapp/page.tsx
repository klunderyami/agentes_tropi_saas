import { sendApprovedDraft } from './send';
import { mutateDraft } from './actions';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic='force-dynamic';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default async function WhatsAppPage({searchParams}:{searchParams:Promise<{org?:string;conversation?:string;review?:string}>}){
  const {org,conversation,review}=await searchParams;
  if(!org||!uuid.test(org)||(conversation&&!uuid.test(conversation))) notFound();
  const db=await createSupabaseServerClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) redirect('/login');
  const [membership,organization]=await Promise.all([
    db.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
    db.from('organizations').select('name,status').eq('id',org).maybeSingle()
  ]);
  if(!membership.data||organization.data?.status!=='active') notFound();
  const conversations=await db.from('whatsapp_conversations').select('id,contact_wa_id,last_message_at').eq('organization_id',org).order('last_message_at',{ascending:false}).limit(50);
  const selected=conversation?await db.from('whatsapp_conversations').select('id').eq('organization_id',org).eq('id',conversation).maybeSingle():null;
  if(conversation&&!selected?.data) notFound();
  const messages=conversation?await db.from('whatsapp_inbound_messages').select('id,message_type,text_body,received_at').eq('organization_id',org).eq('conversation_id',conversation).order('received_at',{ascending:false}).limit(50):null;
  const drafts=conversation?await db.from('whatsapp_drafts').select('id,body,status,updated_at,send_status').eq('organization_id',org).eq('conversation_id',conversation).order('created_at',{ascending:false}).limit(30):null;
  const editable=['owner','admin'].includes(membership.data.role);
  return <main className="mx-auto max-w-6xl space-y-5 p-6">
    <Link href={'/workspace?org='+org+'#whatsapp-inbox'}>Volver al espacio empresarial</Link>
    <h1 className="text-2xl font-bold">Conversaciones WhatsApp · {organization.data.name}</h1>
    <p>Consulta mensajes y revisa respuestas. El envío requiere autorización explícita.</p>
    <div className="grid gap-4 md:grid-cols-2">
      <section className="card space-y-3 p-4"><h2 className="font-bold">Últimas 50 conversaciones</h2>
      {conversations.error?<p>No se pudieron cargar las conversaciones.</p>:conversations.data?.length?conversations.data.map(c=><Link key={c.id} className="block rounded border p-3" href={'/workspace/whatsapp?org='+org+'&conversation='+c.id}>{c.contact_wa_id} · {new Date(c.last_message_at).toLocaleString('es-MX')}</Link>):<p>Sin conversaciones.</p>}</section>
      <section className="card space-y-3 p-4"><h2 className="font-bold">Mensajes recientes</h2>
      {!conversation?<p>Selecciona una conversación.</p>:messages?.error?<p>No se pudieron cargar los mensajes.</p>:messages?.data?.slice().reverse().map(m=><article key={m.id} className="rounded border p-3"><p className="text-xs">{new Date(m.received_at).toLocaleString('es-MX')}</p><p className="whitespace-pre-wrap break-words">{m.text_body??m.message_type}</p></article>)}
      </section>
    </div>
    {conversation&&<section className="card space-y-4 p-5"><h2 className="font-bold">Borradores de respuesta</h2>
      {review?.startsWith('send_')&&<p role="status">{review==='send_accepted'?'Aceptado por Meta; entrega no confirmada.':review==='send_uncertain'?'Resultado incierto. No repetir el envío.':review==='send_disabled'?'Envíos desactivados.':'Envío bloqueado por permisos, estado o ventana de atención.'}</p>}
      {review==='saved'&&<p role="status">Cambio guardado. No se ha enviado ningún mensaje.</p>}
      {review==='error'&&<p role="alert">No se pudo guardar. Actualiza la conversación y revisa los permisos.</p>}
      {editable&&<form action={mutateDraft} className="space-y-2">
        <input type="hidden" name="org" value={org}/><input type="hidden" name="conversation" value={conversation}/>
        <textarea name="body" required maxLength={4096} className="w-full rounded border p-3" placeholder="Escribe o pega el borrador generado por el agente"/>
        <button name="operation" value="create" className="rounded border p-2">Guardar borrador</button>
      </form>}
      {drafts?.error?<p>No se pudieron consultar los borradores.</p>:drafts?.data?.map(d=><article key={d.id} className="rounded border p-3">
        <p className="font-semibold">{d.status}</p>
        {editable&&d.status==='draft'?<form action={mutateDraft} className="space-y-2">
          <input type="hidden" name="org" value={org}/><input type="hidden" name="conversation" value={conversation}/><input type="hidden" name="draft" value={d.id}/><input type="hidden" name="revision" value={d.updated_at}/>
          <textarea name="body" required maxLength={4096} defaultValue={d.body} className="w-full rounded border p-2"/>
          <button name="operation" value="edit" className="rounded border p-2">Guardar edición</button>
        </form>:<p className="whitespace-pre-wrap break-words">{d.body}</p>}
        {editable&&d.status==='draft'&&<form action={mutateDraft} className="mt-2 flex gap-2">
          <input type="hidden" name="org" value={org}/><input type="hidden" name="conversation" value={conversation}/><input type="hidden" name="draft" value={d.id}/><input type="hidden" name="revision" value={d.updated_at}/>
          <button name="operation" value="approve" className="rounded border p-2">Aprobar texto guardado</button><button name="operation" value="reject" className="rounded border p-2">Rechazar</button>
        </form>}
        {d.status==='approved'&&<p>Envío: {d.send_status}</p>}
        {editable&&d.status==='approved'&&d.send_status==='not_sent'&&process.env.WHATSAPP_SEND_ENABLED==='true'&&<form action={sendApprovedDraft}>
          <input type="hidden" name="org" value={org}/><input type="hidden" name="conversation" value={conversation}/><input type="hidden" name="draft" value={d.id}/>
          <button className="rounded border p-2">Enviar respuesta aprobada a WhatsApp</button>
        </form>}
      </article>)}
    </section>}
  </main>;
}
