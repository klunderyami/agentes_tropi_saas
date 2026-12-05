import { createSupabaseServerClient } from '@/lib/supabase/server';
import { integrationCatalog } from '@/lib/integrations/catalog';
import { mutateIntegration } from './integration-actions';

export async function IntegrationManagement({org,feedback}:{org:string;feedback?:string}){
  const db=await createSupabaseServerClient();
  const {data,error}=await db.from('workspace_integrations').select('provider,status,settings').eq('organization_id',org);
  return <section id="integrations" className="card space-y-4 p-6">
    <h2 className="text-xl font-bold">Integraciones empresariales</h2>
    <p>Guarda las credenciales de tus proveedores. Guardar no activa envíos ni verifica la conexión.</p>
    {feedback==='verified'&&<p role="status">El proveedor confirmó el acceso al recurso configurado.</p>}
    {feedback==='verification_failed'&&<p role="alert">No se pudo verificar la conexión. Revisa los identificadores, token y configuración del servidor.</p>}
    {feedback==='saved'&&<p role="status">Configuración guardada, pendiente de verificación.</p>}
    {feedback==='disconnected'&&<p role="status">Credenciales locales eliminadas. Revoca el token en el proveedor si corresponde.</p>}
    {feedback==='error'&&<p role="alert">No se pudo completar la operación. Revisa los permisos y la configuración del servidor.</p>}
    {error?<p>No se pudieron consultar las conexiones.</p>:<div className="grid gap-4 md:grid-cols-2">{integrationCatalog.map(provider=>{
      const row=data?.find(r=>r.provider===provider.key);
      return <details key={provider.key} className="rounded border p-4"><summary className="font-semibold">{provider.name} · {row?.status==='verified'?'Verificada':row?.status==='error'?'Error de verificación':row?'Configurada (sin verificar)':'Sin conexión'}</summary>
        <form action={mutateIntegration} className="mt-4 space-y-3" autoComplete="off">
          <input type="hidden" name="org" value={org}/><input type="hidden" name="provider" value={provider.key}/><input type="hidden" name="operation" value="save"/>
          {provider.fields.map(field=><label key={field} className="block text-sm">{field.replaceAll('_',' ')}<input required name={field} maxLength={1000} defaultValue={typeof row?.settings?.[field]==='string'?row.settings[field]:''} className="block w-full rounded border p-2"/></label>)}
          {provider.secretFields.map(field=><label key={field} className="block text-sm">{field.replaceAll('_',' ')}<input required type="password" name={field} maxLength={8000} autoComplete="new-password" className="block w-full rounded border p-2"/></label>)}
          <button className="rounded bg-brand-green px-4 py-2 text-white">Guardar conexión</button>
        </form>
        {row&&['whatsapp','facebook','instagram','make','google','n8n'].includes(provider.key)&&<form action={mutateIntegration} className="mt-3"><input type="hidden" name="org" value={org}/><input type="hidden" name="provider" value={provider.key}/><input type="hidden" name="operation" value="verify"/><button className="rounded border px-3 py-2">Verificar conexión</button></form>}
        {row&&<form action={mutateIntegration} className="mt-3"><input type="hidden" name="org" value={org}/><input type="hidden" name="provider" value={provider.key}/><input type="hidden" name="operation" value="disconnect"/><button className="rounded border px-3 py-2">Eliminar conexión local</button></form>}
      </details>;
    })}</div>}
  </section>;
}
