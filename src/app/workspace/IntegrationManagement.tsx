import { createSupabaseServerClient } from '@/lib/supabase/server';
import { integrationCatalog } from '@/lib/integrations/catalog';
import { loadMetaChoices } from '@/lib/integrations/meta-selection';
import { metaOAuthConfig } from '@/lib/integrations/meta-oauth';
import { mutateIntegration } from './integration-actions';

const socialGuides: Record<string, { steps: string[]; url: string }> = {
  facebook: { steps: ['Abre tu aplicación en Meta Developers y configura la API de páginas.', 'Obtén el ID de tu página y un token de página con los permisos necesarios.', 'Introduce los datos, guarda y pulsa Verificar conexión.'], url: 'https://developers.facebook.com/tools/explorer/' },
  instagram: { steps: ['Usa una cuenta profesional vinculada a una página de Facebook.', 'Obtén el ID de Instagram y un token compatible con la API de Instagram mediante Facebook Login.', 'Introduce los datos, guarda y verifica la conexión.'], url: 'https://developers.facebook.com/tools/explorer/' },
  whatsapp: { steps: ['Abre WhatsApp > Configuración de la API en Meta Developers.', 'Copia el ID del número de teléfono, el ID de la cuenta comercial y el token autorizado.', 'Guarda y verifica. La recepción requiere configurar también el webhook.'], url: 'https://developers.facebook.com/apps/' },
};
const fieldLabels: Record<string,string> = {page_id:'ID de página de Facebook',account_id:'ID de cuenta profesional de Instagram',phone_number_id:'ID del número de teléfono',business_account_id:'ID de cuenta de WhatsApp Business',access_token:'Token de acceso (privado)'};

export async function IntegrationManagement({org,feedback}:{org:string;feedback?:string}){
  const db=await createSupabaseServerClient();
  const {data,error}=await db.from('workspace_integrations').select('provider,status,settings').eq('organization_id',org);
  let metaReady=false;
  let metaDiagnostic='';
  try { metaOAuthConfig(); metaReady=true; } catch (error) { const code=error instanceof Error?error.message:''; metaDiagnostic=['META_APP_ID_INVALID','META_APP_SECRET_MISSING','META_GRAPH_API_VERSION_INVALID','META_OAUTH_ORIGIN_MISSING','INVALID_META_ORIGIN'].includes(code)?code:'META_CONFIG_INVALID'; }
  const choices=feedback==='meta_discovered'?await loadMetaChoices(org):[];
  return <section id="integrations" className="card space-y-4 p-6">
    <h2 className="text-xl font-bold">Redes sociales e integraciones</h2>
    <div className="rounded-xl border p-4 space-y-2"><h3 className="font-semibold">WhatsApp Business · recepción de mensajes</h3><p className="text-sm">Conecta y verifica el número de tu empresa en el formulario de WhatsApp. El administrador general debe configurar el webhook de la aplicación central de Meta y suscribirse al evento messages. No necesitas compartir la clave secreta de la aplicación.</p><p className="text-sm">Los mensajes recibidos se asignan al negocio según el identificador del número. Los envíos requieren autorización y configuración adicional.</p><a className="text-sm underline" href={"/workspace?org="+encodeURIComponent(org)+"&section=whatsapp"}>Consultar bandeja de WhatsApp</a></div>
    <p>Conecta Facebook e Instagram con el botón de Meta. No necesitas crear una aplicación ni copiar tokens. La configuración manual es una opción avanzada.</p>
    <div className="rounded-xl border p-4 space-y-2">
      <h3 className="font-semibold">Conexión centralizada de Meta</h3>
      <p className="text-sm">Facebook e Instagram: autoriza tus cuentas desde Meta. Selecciona las cuentas que deseas conectar. Guardar no activa publicaciones ni envíos.</p>
      <p role="status" className="text-sm">{metaReady?"Configuración central disponible. Falta autorizar las cuentas en Meta.":"Configuración central incompleta o inválida. Contacta con la administración; puedes usar la conexión manual."}</p>
      <form method="post" action="/api/integrations/meta/start">
        <input type="hidden" name="org" value={org}/>
        <button disabled={!metaReady} className="rounded bg-brand-green px-4 py-2 text-white disabled:opacity-50">Conectar Facebook e Instagram</button>
      </form>
      {!metaReady&&<p role="alert" className="text-sm">Código para soporte: {metaDiagnostic}</p>}
      <ol className="list-decimal pl-5 text-sm"><li>Inicia sesión en Facebook con acceso a la página de tu negocio.</li><li>Autoriza las cuentas que deseas conectar.</li><li>Selecciona tu página y guarda.</li></ol>
    </div>
    {feedback==='meta_discovered'&&<div className="rounded-xl border p-4 space-y-3">
      <h3 className="font-semibold">Cuentas autorizadas</h3>
      {choices.length===0?<p role="status">La autorización caducó o no hay cuentas disponibles. Inicia una nueva conexión.</p>:<>
        <p className="text-sm">Selecciona la página de tu empresa y, si está vinculada, su cuenta profesional de Instagram.</p>
        <form method="post" action="/api/integrations/meta/select" className="space-y-3">
        <input type="hidden" name="org" value={org}/>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Selección de página</legend>
          {choices.map(page=><label key={page.id} className="flex items-start gap-3 rounded-lg border p-3">
            <input required type="radio" name="meta_page" value={page.id}/>
            <span><strong>{page.name}</strong><span className="block text-sm">{page.instagram?'Instagram: '+(page.instagram.username??page.instagram.id):'Sin Instagram profesional vinculado'}</span></span>
          </label>)}
          </fieldset>
        <label className="flex gap-2 text-sm"><input type="checkbox" name="connect_instagram" value="yes"/>Conectar también Instagram si está vinculado a la página seleccionada.</label>
        <p className="text-xs">Guardar reemplaza la conexión local de Facebook y, si lo solicitas y está vinculada, la de Instagram. No activa publicaciones.</p>
        <button className="rounded bg-brand-green px-4 py-2 text-white">Guardar selección</button>
        </form>
      </>}
    </div>}
    {feedback==='meta_saved'&&<p role="status">Conexiones guardadas. Verifica cada cuenta antes de utilizarla.</p>}
    {feedback==='meta_no_accounts'&&<p role="alert">No se encontraron páginas autorizadas.</p>}
    {feedback==='meta_denied'&&<p role="alert">Autorización cancelada.</p>}
    {['meta_failed','meta_invalid_state'].includes(feedback??'')&&<p role="alert">No se pudo completar la autorización. Inicia una nueva conexión.</p>}
    {feedback==='verified'&&<p role="status">El proveedor confirmó el acceso al recurso configurado.</p>}
    {feedback==='verification_failed'&&<p role="alert">No se pudo verificar la conexión. Revisa los identificadores, token y configuración del servidor.</p>}
    {feedback==='saved'&&<p role="status">Configuración guardada, pendiente de verificación.</p>}
    {feedback==='disconnected'&&<p role="status">Credenciales locales eliminadas. Revoca el token en el proveedor si corresponde.</p>}
    {feedback==='error'&&<p role="alert">No se pudo completar la operación. Revisa los permisos y la configuración del servidor.</p>}
    {error?<p>No se pudieron consultar las conexiones.</p>:<div className="grid gap-4 md:grid-cols-2">{integrationCatalog.map(provider=>{
      const row=data?.find(r=>r.provider===provider.key);
      return <details key={provider.key} open={provider.key==='whatsapp'} className="rounded-xl border p-4"><summary className="font-semibold">{provider.name} · {row?.status==='verified'?'Verificada':row?.status==='error'?'Error de verificación':row?'Configurada (sin verificar)':'Sin conexión'}</summary>
        {socialGuides[provider.key] && <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-800"><h3 className="font-semibold">Cómo conectar</h3><ol className="mt-2 list-decimal space-y-1 pl-5">{socialGuides[provider.key].steps.map(step=><li key={step}>{step}</li>)}</ol><a className="mt-2 inline-block underline" href={socialGuides[provider.key].url} target="_blank" rel="noopener noreferrer">Abrir herramientas de Meta</a><p className="mt-2 text-xs">La verificación confirma acceso al recurso, no permisos de publicación. No compartas el token fuera de este formulario.</p></div>}
        <form action={mutateIntegration} className="mt-4 space-y-3" autoComplete="off">
          <input type="hidden" name="org" value={org}/><input type="hidden" name="provider" value={provider.key}/><input type="hidden" name="operation" value="save"/>
          {provider.fields.map(field=><label key={field} className="block text-sm">{fieldLabels[field]??field.replaceAll('_',' ')}<input required name={field} maxLength={1000} defaultValue={typeof row?.settings?.[field]==='string'?row.settings[field]:''} className="block w-full rounded border p-2"/></label>)}
          {provider.secretFields.map(field=><label key={field} className="block text-sm">{fieldLabels[field]??field.replaceAll('_',' ')}<input required type="password" name={field} maxLength={8000} autoComplete="new-password" className="block w-full rounded border p-2"/></label>)}
          <button className="rounded bg-brand-green px-4 py-2 text-white">Guardar conexión</button>
        </form>
        {row&&['whatsapp','facebook','instagram','make','google','n8n'].includes(provider.key)&&<form action={mutateIntegration} className="mt-3"><input type="hidden" name="org" value={org}/><input type="hidden" name="provider" value={provider.key}/><input type="hidden" name="operation" value="verify"/><button className="rounded border px-3 py-2">Verificar conexión</button></form>}
        {row&&<form action={mutateIntegration} className="mt-3"><input type="hidden" name="org" value={org}/><input type="hidden" name="provider" value={provider.key}/><input type="hidden" name="operation" value="disconnect"/><button className="rounded border px-3 py-2">Eliminar conexión local</button></form>}
      </details>;
    })}</div>}
  </section>;
}
