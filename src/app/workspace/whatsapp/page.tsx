import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic='force-dynamic';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default async function WhatsAppPage({searchParams}:{searchParams:Promise<{org?:string;conversation?:string}>}){
  const {org,conversation}=await searchParams;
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
  return <main className="mx-auto max-w-6xl space-y-5 p-6">
    <Link href={'/workspace?org='+org+'#whatsapp-inbox'}>Volver al espacio empresarial</Link>
    <h1 className="text-2xl font-bold">Conversaciones WhatsApp · {organization.data.name}</h1>
    <p>Consulta de mensajes entrantes. No se realizan envíos.</p>
    <div className="grid gap-4 md:grid-cols-2">
      <section className="card space-y-3 p-4"><h2 className="font-bold">Últimas 50 conversaciones</h2>
      {conversations.error?<p>No se pudieron cargar las conversaciones.</p>:conversations.data?.length?conversations.data.map(c=><Link key={c.id} className="block rounded border p-3" href={'/workspace/whatsapp?org='+org+'&conversation='+c.id}>{c.contact_wa_id} · {new Date(c.last_message_at).toLocaleString('es-MX')}</Link>):<p>Sin conversaciones.</p>}</section>
      <section className="card space-y-3 p-4"><h2 className="font-bold">Mensajes recientes</h2>
      {!conversation?<p>Selecciona una conversación.</p>:messages?.error?<p>No se pudieron cargar los mensajes.</p>:messages?.data?.slice().reverse().map(m=><article key={m.id} className="rounded border p-3"><p className="text-xs">{new Date(m.received_at).toLocaleString('es-MX')}</p><p className="whitespace-pre-wrap break-words">{m.text_body??m.message_type}</p></article>)}
      </section>
    </div>
  </main>;
}
