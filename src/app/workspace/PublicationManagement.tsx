import 'server-only';
import { uploadPublicationMedia } from './media-actions';
import { PublicationCalendar } from './PublicationCalendar';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { managePublication, sendApprovedPublication } from './publication-actions';

const labels:Record<string,string>={draft:'Borrador',approved:'Aprobada',scheduled:'Programada',sending:'En ejecución',published:'Publicada',failed:'Fallida',uncertain:'Resultado incierto',cancelled:'Cancelada'};
export async function PublicationManagement({org,feedback,month:requestedMonth}:{org:string;feedback?:string;month?:string}) {
 const session=await createSupabaseServerClient();
 const {data:{user},error}=await session.auth.getUser();
 if(error||!user) return null;
 const [member,organization]=await Promise.all([
 session.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
 session.from('organizations').select('status').eq('id',org).maybeSingle()
 ]);
 if(member.error||organization.error||!['owner','admin'].includes(member.data?.role??'')||organization.data?.status!=='active') return null;
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) return <p>Publicaciones no configuradas.</p>;
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error:loadError}=await db.from('social_publications').select('id,provider,body,status,scheduled_at,external_id,created_at,media_path').eq('organization_id',org).order('created_at',{ascending:false}).limit(50);
 const month=requestedMonth&&/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(requestedMonth)?requestedMonth:new Date().toISOString().slice(0,7);
 const [year,m]=month.split('-').map(Number);
 const start=new Date(Date.UTC(year,m-1,1)).toISOString(),end=new Date(Date.UTC(year,m,1)).toISOString();
 const calendar=await db.from('social_publications').select('id,provider,body,status,scheduled_at').eq('organization_id',org).gte('scheduled_at',start).lt('scheduled_at',end).order('scheduled_at').limit(501);
 return <section id="publications" className="card space-y-5 p-6">
 <h2 className="text-xl font-bold">Centro de publicaciones</h2>
 <p className="text-sm">Prepara, aprueba y programa contenido. {process.env.FACEBOOK_PUBLISH_ENABLED==='true'?'El envío de Facebook está habilitado.':'El envío real está desactivado.'}</p>
 {feedback==='published'&&<p role="status">Publicación confirmada por Facebook.</p>}
 {feedback==='uncertain'&&<p role="alert">Resultado incierto. Comprueba Facebook antes de volver a publicar.</p>}
 {feedback==='disabled'&&<p role="status">El envío real está desactivado.</p>}
 {feedback==='unavailable'&&<p role="alert">Publicación o conexión no disponible.</p>}
 {feedback==='failed'&&<p role="alert">No se pudo ejecutar la publicación.</p>}
 {feedback==='media_saved'&&<p role="status">Imagen guardada correctamente.</p>}
 {feedback==='saved'&&<p role="status">Cambios guardados.</p>}
 {feedback==='error'&&<p role="alert">No se pudo completar la operación. Revisa los datos y permisos.</p>}
 <form action={managePublication} className="grid gap-3">
 <input type="hidden" name="org" value={org}/><input type="hidden" name="operation" value="create"/>
 <label>Red social<select name="provider" className="block w-full rounded border p-2"><option value="facebook">Facebook</option><option value="instagram">Instagram (imagen y descripción)</option></select></label>
 <label>Contenido<textarea name="body" required maxLength={10000} rows={4} className="block w-full rounded border p-3"/></label>
 <button className="rounded bg-brand-green px-4 py-2 text-white">Guardar borrador</button>
 </form>
 {calendar.error?<p role="alert">No se pudo cargar el calendario.</p>:<><PublicationCalendar org={org} month={month} entries={(calendar.data??[]).slice(0,500)}/>{(calendar.data?.length??0)>500&&<p>Calendario limitado a 500 publicaciones.</p>}</>}
 <h3 className="font-bold">Últimas 50 publicaciones</h3>
 {loadError?<p role="alert">No se pudieron cargar las publicaciones.</p>:!data?.length?<p>No hay publicaciones.</p>:data.map(row=><article key={row.id} className="space-y-3 rounded-xl border p-4">
 <p className="font-semibold">{row.provider} · {labels[row.status]??row.status}</p>
 <p className="whitespace-pre-wrap break-words">{row.body}</p>
 {row.scheduled_at&&<p className="text-sm">Programada (UTC): {new Date(row.scheduled_at).toISOString()}</p>}
 {row.external_id&&<p className="text-xs">Referencia: {row.external_id}</p>}
 {row.provider==='instagram'&&<div className="space-y-2">
 {row.media_path?<p className="text-sm">Imagen JPEG asociada al contenido.</p>:<p className="text-sm">Sin imagen asociada.</p>}
 {row.status==='draft'&&!row.media_path&&<form action={uploadPublicationMedia} className="space-y-2">
 <input type="hidden" name="org" value={org}/><input type="hidden" name="id" value={row.id}/>
 <label className="block text-sm">Imagen JPEG (máximo 900 KiB)<input className="block w-full rounded border p-2" type="file" name="image" accept="image/jpeg" required/></label>
 <button className="rounded border px-3 py-2">Adjuntar imagen</button>
 </form>}
 {row.status==='draft'&&(!row.media_path||row.body.length>2200)&&<p role="status" className="text-sm">Para aprobar Instagram, adjunta una imagen y utiliza hasta 2200 caracteres.</p>}
 </div>}
 {row.status==='draft'&&(row.provider!=='instagram'||(row.media_path&&row.body.length<=2200))&&<form action={managePublication} className="space-y-2">
 <input type="hidden" name="org" value={org}/><input type="hidden" name="id" value={row.id}/><input type="hidden" name="operation" value="approve"/>
 <label className="block text-sm">Fecha opcional con zona horaria (ISO 8601)<input name="schedule" placeholder="2027-01-15T10:00:00-06:00" className="block w-full rounded border p-2"/></label>
 <button className="rounded border px-3 py-2">Aprobar / programar</button></form>}
 {row.provider==='facebook'&&row.status==='approved'&&<form action={sendApprovedPublication} className="space-y-2">
 <input type="hidden" name="org" value={org}/><input type="hidden" name="id" value={row.id}/>
 <label className="block text-sm"><input type="checkbox" name="confirm" value="yes" required/> Confirmo el envío público de este contenido a Facebook.</label>
 <button disabled={process.env.FACEBOOK_PUBLISH_ENABLED!=='true'} className="rounded bg-brand-green px-3 py-2 text-white disabled:opacity-50">Publicar ahora</button>
 </form>}
 {['draft','approved','scheduled'].includes(row.status)&&<form action={managePublication}><input type="hidden" name="org" value={org}/><input type="hidden" name="id" value={row.id}/><input type="hidden" name="operation" value="cancel"/><button className="rounded border px-3 py-2">Cancelar</button></form>}
 </article>)}
 </section>;
}
