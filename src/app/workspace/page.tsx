import Link from 'next/link';
import { BillingAccess } from './BillingAccess';
import { workspaceBillingAccess } from '@/lib/billing/workspace-access';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createOrganization, saveBusinessProfile } from './actions';
import { PublicationManagement } from './PublicationManagement';
import { IntegrationManagement } from './IntegrationManagement';
import { MemberManagement } from './MemberManagement';
import { PendingInvitations, type PendingInvitation } from './PendingInvitations';

export const dynamic = 'force-dynamic';

type Params = { billing?: string; section?: string; purchase?: string; q?: string; module?: string; access?: string; org?: string; saved?: string; error?: string; members?: string; integration?: string; publication?: string; month?: string };
const errors: Record<string,string> = {
  organization: 'No se pudo crear la empresa. Comprueba si ya tienes una organización como propietario.',
  forbidden: 'No tienes permisos para esta acción.',
  save: 'No fue posible guardar el perfil.',
  website: 'El sitio web debe comenzar con http o https.',
  'invalid-name': 'El nombre debe contener entre 2 y 120 caracteres.',
  'invalid-org': 'Organización no válida.',
  'invalid-member': 'Usuario o rol no válido.',
  'add-member': 'No fue posible agregar el usuario. Debe tener una cuenta existente y no pertenecer todavía a esta empresa.',
  'member-role': 'No fue posible cambiar el rol.',
  'remove-member': 'No fue posible retirar al usuario.',
  'invite-member': 'No se pudo crear la invitación. Verifica que el correo no esté invitado o ya sea miembro.',
  'revoke-invite': 'No se pudo revocar la invitación.',
  'invalid-invite': 'La invitación no es válida.',
  'accept-invite': 'No se pudo aceptar la invitación. Comprueba el correo confirmado y la vigencia.',
};

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<Params> }) {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect('/login');
  const params = await searchParams;
  const { data: memberships, error: membershipError } = await supabase
    .from('organization_members').select('organization_id,role').eq('user_id',user.id).order('organization_id');
  if (membershipError) return <main className="p-8">Error al consultar membresías. Revisa la configuración Supabase.</main>;
  const errorMessage = params.error ? errors[params.error] ?? 'Operación no completada.' : null;
  const { data: invitationRows, error: invitationsError } = await supabase.rpc('list_my_invitations');
  const invitations: PendingInvitation[] = !invitationsError && Array.isArray(invitationRows)
    ? invitationRows as PendingInvitation[] : [];
  if (!memberships?.length) return <main className="mx-auto max-w-2xl space-y-6 p-8">
    <section className="tropi-hero space-y-4"><p className="tropi-kicker">Bienvenido · Paso 1 de 3</p><h1 className="text-3xl font-bold">Crea tu espacio empresarial</h1><p>Configura tu negocio y comienza a trabajar con tus agentes especializados.</p></section>
    <div className="card space-y-2 p-5"><h2 className="font-bold">Tu prueba gratuita</h2><p>5 días desde la creación de tu primera empresa, 10 agentes y hasta 25 ejecuciones. No necesitas tarjeta.</p><p className="text-sm text-stone-600">Después podrás contratar Emprendedor por $299 MXN al mes. Los datos de tu negocio estarán aislados de otras empresas.</p></div>
    {errorMessage && <p role="alert" className="rounded bg-amber-50 p-3 text-amber-900">{errorMessage}</p>}
    <PendingInvitations invitations={invitations} />
    <form action={createOrganization} className="card space-y-4 p-6">
      <label className="block font-semibold">Nombre comercial
        <input name="name" minLength={2} maxLength={120} required className="mt-2 w-full rounded border p-3" />
      </label>
      <button className="rounded bg-brand-green px-4 py-3 text-white">Crear empresa y comenzar</button>
    </form>
  </main>;

  const { data: organizations, error: orgError } = await supabase.from('organizations')
    .select('id,name,status,timezone').in('id',memberships.map(m=>m.organization_id)).order('name');
  if (orgError || !organizations?.length) return <main className="p-8">No se pudieron cargar las organizaciones.</main>;
  const selectedId = params.org ?? organizations[0].id;
  const membership = memberships.find(m=>m.organization_id===selectedId);
  const organization = organizations.find(o=>o.id===selectedId);
  if (!membership || !organization) return <main className="p-8">No tienes acceso a esta organización. <Link href="/workspace">Volver</Link></main>;
  const { data: platformAdmin } = await supabase.rpc('is_platform_admin');
  if (organization.status !== 'active') return <main className="mx-auto max-w-2xl space-y-4 p-8">
    <h1 className="text-2xl font-bold">Empresa no activa</h1>
    <p>El acceso operativo de {organization.name} está pausado. Contacta con la administración de la plataforma.</p>
    {organizations.filter(o=>o.status==='active').map(o=><Link key={o.id} href={'/workspace?org='+o.id}>{o.name}</Link>)}
    {platformAdmin === true && <Link href="/platform">Administración global</Link>}
    <form action="/auth/signout" method="post"><button>Cerrar sesión</button></form>
  </main>;
  const editable = ['owner','admin'].includes(membership.role);
  const [profile,catalog,entitlements,runs,usage,inbound] = await Promise.all([
    supabase.from('business_profiles').select('business_name,industry,description,website_url').eq('organization_id',selectedId).maybeSingle(),
    supabase.from('agent_catalog').select('key,name,module,description,tier,status,external_code').not('external_code','is',null).order('sort_order'),
    supabase.from('organization_agent_entitlements').select('agent_key,starts_at,expires_at').eq('organization_id',selectedId),
    supabase.from('agent_runs').select('id,status,created_at').eq('organization_id',selectedId).order('created_at',{ascending:false}).limit(5),
    supabase.from('usage_events').select('id,metric,quantity,unit,occurred_at').eq('organization_id',selectedId).order('occurred_at',{ascending:false}).limit(5),
    supabase.from('whatsapp_inbound_messages').select('id,sender_wa_id,message_type,text_body,received_at').eq('organization_id',selectedId).order('received_at',{ascending:false}).limit(15),
  ]);
  if (profile.error || catalog.error || entitlements.error || runs.error || usage.error || inbound.error)
    return <main className="p-8">No se pudieron cargar los datos empresariales. Comprueba las migraciones y políticas RLS.</main>;
  const now=Date.now();
  const permitted=new Set((entitlements.data??[])
    .filter(e=>Date.parse(e.starts_at)<=now && (!e.expires_at||Date.parse(e.expires_at)>now))
    .map(e=>e.agent_key));
  const billing = process.env.BILLING_ACCESS_ENABLED === 'true' ? await workspaceBillingAccess(selectedId) : null;
  if (billing && (billing.state==='blocked'||billing.state==='unavailable'||(billing.state!=='pilot'&&billing.remainingRuns===0))) permitted.clear();
  const agents=catalog.data??[];
  const query=(params.q??'').slice(0,120).toLocaleLowerCase('es');
  const modules=Array.from(new Set(agents.map(a=>a.module).filter(Boolean)));
  const filtered=agents.filter(a=>(!query || [a.name,a.description,a.external_code].join(' ').toLocaleLowerCase('es').includes(query)) && (!params.module || a.module===params.module) && (params.access!=='available' || permitted.has(a.key)));
  const section=params.section??(params.publication||params.month?'publications':params.integration?'networks':params.members||params.saved?'business':params.q||params.module||params.access?'agents':'home');
  const plans=section==='plans'?await supabase.from('subscription_plans').select('key,name,description,price_cents,currency,limits').eq('is_public',true).order('sort_order'):null;

  const navigation=[['home','Inicio'],['agents','Agentes IA'],['activity','Actividad'],['plans','Planes y suscripciones'],['business','Mi empresa'],['whatsapp','WhatsApp'],...(editable?[['publications','Publicaciones'],['networks','Centro de redes']]:[])];
  const sectionHref=(s:string)=>'/workspace?org='+selectedId+'&section='+s;
  return <div className="tropi-shell"><aside className="tropi-sidebar"><Link href="/" className="tropi-brand">✦ Tropi Intelligence<span>AI SUITE</span></Link><details open className="space-y-3"><summary className="cursor-pointer font-semibold">Menú empresarial</summary><nav className="tropi-nav" aria-label="Secciones">{navigation.map(([key,label])=><Link key={key} href={sectionHref(key)} aria-current={section===key?'page':undefined} className={section===key?'font-bold underline':''}>{label}</Link>)}</nav></details><Link href="/workspace" className="tropi-side-link">Espacio empresarial</Link><form action="/auth/signout" method="post"><button className="tropi-side-link">Cerrar sesión</button></form></aside><main className="min-w-0 space-y-8 p-5 md:p-8">
    <header className="tropi-hero">
      <p className="tropi-kicker">Tropi Intelligence · Espacio empresarial · {membership.role}</p>
      <h1 className="mt-4 text-4xl font-bold md:text-5xl">{organization.name}</h1><p className="mt-3 text-lg">Tu centro de inteligencia empresarial.</p>
      <p className="text-sm">Empresa: {organization.status}. Motor de ejecución en beta.</p>
    </header>
    {platformAdmin === true && <Link href="/platform" className="inline-block rounded border px-4 py-2">Administración global</Link>}
    {section==="home" && billing?.state==="trial" && <section className="card space-y-4 p-6"><h2 className="text-xl font-bold">Comienza a trabajar con tu equipo de IA</h2><div className="grid gap-3 sm:grid-cols-3"><div className="rounded-xl border p-4"><strong>1. Empresa creada</strong><p className="mt-2 text-sm">Tu espacio ya está disponible.</p></div><Link href={sectionHref("business")} className="rounded-xl border p-4"><strong>2. Completa tu perfil</strong><p className="mt-2 text-sm">Agrega información para personalizar tus resultados.</p></Link><Link href={sectionHref("agents")+"&access=available"} className="rounded-xl border p-4"><strong>3. Ejecuta un agente</strong><p className="mt-2 text-sm">Explora los agentes incluidos en tu prueba.</p></Link></div></section>}
    <nav aria-label="Organizaciones" className="flex flex-wrap gap-2">
      {organizations.map(org=><Link key={org.id} href={'/workspace?org='+org.id} aria-current={org.id===selectedId?'page':undefined}
        className="rounded-lg border px-3 py-2 text-sm">{org.name}</Link>)}
    </nav>
    {errorMessage && <p role="alert" className="rounded bg-amber-50 p-3 text-amber-900">{errorMessage}</p>}
    {params.saved==='1' && <p role="status" className="rounded bg-green-50 p-3">Perfil guardado.</p>}
    {params.members==='invited' && <p role="status" className="rounded bg-green-50 p-3">Invitación creada. Comparte el aviso con la persona destinataria para que se registre e ingrese con su correo confirmado.</p>}
    {params.members==='joined' && <p role="status" className="rounded bg-green-50 p-3">Invitación aceptada. Ya tienes acceso a la empresa.</p>}
    {params.members==='updated' && <p role="status" className="rounded bg-green-50 p-3">Equipo actualizado.</p>}
    <PendingInvitations invitations={invitations} />
    {billing && (section==='home'||section==='plans'||section==='agents') && <BillingAccess organizationId={selectedId} {...billing} owner={membership.role==='owner'} billingEnabled={process.env.STRIPE_BILLING_ENABLED==='true'}/>}
    {section==='home'&&<section className="grid gap-4 sm:grid-cols-3">
      <div className="card tropi-metric p-5"><p>Agentes incluidos</p><strong className="text-3xl">{agents.filter(a=>a.tier==='included').length}</strong></div>
      <div className="card tropi-metric p-5"><p>Agentes premium</p><strong className="text-3xl">{agents.filter(a=>a.tier==='premium').length}</strong></div>
      <div className="card tropi-metric p-5"><p>Permisos vigentes</p><strong className="text-3xl">{permitted.size}</strong></div>
    </section>}
    {section==='plans'&&<section className="space-y-5">
      {params.billing==='processing' && <div role="status" className="card space-y-2 p-5"><strong>{billing?.state==='paid'?'Suscripción activa':'Verificando tu suscripción'}</strong><p>{billing?.state==='paid'?'Tu plan está disponible.':'El acceso se habilitará cuando Stripe confirme el pago. No necesitas pagar nuevamente.'}</p><Link href={sectionHref('plans')+'&billing=processing'} className="btn-primary inline-block">Actualizar estado</Link></div>}
      {params.billing==='cancelled' && <div role="status" className="card p-5">Regresaste del proceso de contratación. Consulta el estado de tu plan antes de continuar.</div>}
      <h2 className="text-2xl font-bold">Planes y suscripciones</h2>
      <div className="card p-5"><h3 className="font-bold">Acceso actual de tu empresa</h3><p className="text-3xl font-bold">{permitted.size} agentes con permiso vigente</p><p className="text-sm">Los permisos administrativos y de prueba no equivalen a una suscripción pagada.</p></div>
      <p className="text-sm">Consulta las opciones comerciales. La contratación y los cobros todavía no están habilitados. Los límites anunciados están pendientes de aplicación automática.</p>
      {plans?.error?<p role="alert">No se pudieron consultar los planes.</p>:<div className="grid gap-4 lg:grid-cols-3">{plans?.data?.map(plan=>{
        const keys=Array.isArray(plan.limits?.agent_keys)?plan.limits.agent_keys:[];
        const included=agents.filter(a=>keys.includes(a.key));
        return <article key={plan.key} className="card space-y-4 p-6">
          <h3 className="text-xl font-bold">{plan.name}</h3><p className="text-sm">{plan.description}</p>
          <p className="text-3xl font-bold">{plan.price_cents===null?'Por definir':new Intl.NumberFormat('es-MX',{style:'currency',currency:plan.currency,maximumFractionDigits:2}).format(plan.price_cents/100)} <span className="text-sm font-normal">{plan.currency} / mes</span></p>
          <p className="font-semibold">{included.length} agentes</p><p>{plan.limits?.max_runs_per_month} ejecuciones mensuales</p><p>{plan.limits?.max_organizations} empresas</p>
          <details><summary className="cursor-pointer font-semibold">Ver agentes incluidos</summary><ul className="mt-3 list-disc space-y-1 pl-5 text-sm">{included.map(a=><li key={a.key}>{a.name}</li>)}</ul></details>
          <button disabled className="btn-primary w-full justify-center">Contratación próximamente</button>
        </article>;
      })}</div>}
      <div className="card space-y-2 p-5"><h3 className="font-bold">Agentes adicionales</h3><p>Consulta los especialistas premium en el catálogo. La compra individual aún no está habilitada.</p><Link href={sectionHref('agents')} className="inline-block rounded border px-4 py-2">Explorar agentes</Link></div>
    </section>}
    {section==='business'&&<section id="business" className="card space-y-3 p-6">
      <h2 className="text-xl font-bold">Perfil empresarial</h2>
      <form action={saveBusinessProfile} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="organization_id" value={selectedId} />
        <label className="text-sm">Nombre comercial
          <input name="business_name" required minLength={2} maxLength={120} disabled={!editable} defaultValue={profile.data?.business_name??organization.name} className="mt-1 w-full rounded border p-3" />
        </label>
        <label className="text-sm">Sector
          <input name="industry" maxLength={120} disabled={!editable} defaultValue={profile.data?.industry??''} className="mt-1 w-full rounded border p-3" />
        </label>
        <label className="text-sm sm:col-span-2">Sitio web
          <input name="website_url" type="url" disabled={!editable} defaultValue={profile.data?.website_url??''} className="mt-1 w-full rounded border p-3" />
        </label>
        <label className="text-sm sm:col-span-2">Descripción
          <textarea name="description" maxLength={2000} rows={3} disabled={!editable} defaultValue={profile.data?.description??''} className="mt-1 w-full rounded border p-3" />
        </label>
        {editable && <button className="rounded bg-brand-green px-4 py-3 text-white sm:col-span-2">Guardar cambios</button>}
      </form>
    </section>}
    {section==='agents'&&<section id="agents" className="space-y-3">
      <h2 className="text-xl font-bold">Catálogo de agentes</h2>
      <p className="text-sm">Selecciona un agente con permiso vigente. La ejecución requiere un proveedor IA configurado.</p>
      <form method="get" action="/workspace" className="card grid gap-3 p-4 md:grid-cols-4"><input type="hidden" name="section" value="agents"/><input type="hidden" name="org" value={selectedId}/><input name="q" aria-label="Buscar agentes" placeholder="Buscar por nombre o especialidad" defaultValue={params.q??''} maxLength={120} className="border p-3"/><select name="module" aria-label="Especialidad" defaultValue={params.module??''} className="border p-3"><option value="">Todas las especialidades</option>{modules.map(m=><option key={m} value={m}>{m}</option>)}</select><select name="access" aria-label="Disponibilidad" defaultValue={params.access??''} className="border p-3"><option value="">Todos los agentes</option><option value="available">Mis agentes disponibles</option></select><button className="btn-primary justify-center">Filtrar agentes</button></form><p className="text-sm">{filtered.length} de {agents.length} agentes</p>{['included','premium'].map(tier=><div key={tier} className="space-y-4"><h3 className="text-2xl font-bold">{tier==='included'?'Agentes incluidos · Gratis con tu plan':'Agentes premium · De paga'}</h3>{modules.filter(m=>filtered.some(a=>a.tier===tier&&a.module===m)).map(module=><div key={module} className="space-y-3"><h4 className="font-semibold capitalize">{module}</h4><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{filtered.filter(a=>a.tier===tier&&a.module===module).map(agent=><article key={agent.key} className="card tropi-agent space-y-2 p-5">
        <p className="text-xs uppercase">{agent.module} · {agent.tier}</p>
        <h3 className="font-bold">{agent.name}</h3><p className="text-sm">{agent.description}</p>
        <p className="text-xs">{agent.external_code}</p>
        <p className="text-sm font-semibold">{permitted.has(agent.key)?'Permiso asignado':'Sin permiso'} · {agent.status==='active'?'Activo en catálogo':'Beta'}</p>
      {permitted.has(agent.key) && <Link className="inline-block rounded border px-3 py-2 text-sm" href={'/workspace/agents/'+agent.key+'?org='+selectedId}>Abrir agente</Link>}
      {!permitted.has(agent.key)&&agent.tier==='premium'&&<Link className="btn-primary inline-block" href={sectionHref('agents')+'&purchase='+encodeURIComponent(agent.key)}>Comprar agente</Link>}
      </article>)}</div></div>)}</div>)}
    {params.purchase&&agents.some(a=>a.key===params.purchase&&a.tier==='premium')&&<div role="status" className="card p-4">Agente seleccionado: {agents.find(a=>a.key===params.purchase)?.name}. La contratación todavía no está habilitada. No se realizará ningún cobro.</div>}
    </section>}
    {(section==='home'||section==='activity')&&<section id="activity" className="grid gap-4 md:grid-cols-2">
      <article className="card p-5"><h2 className="mb-3 font-bold">Últimas ejecuciones</h2>
        {runs.data?.length?<ul>{runs.data.map(r=><li key={r.id}>{r.status} · {new Date(r.created_at).toLocaleDateString('es-MX')}</li>)}</ul>:<p>Sin ejecuciones registradas.</p>}
      </article>
      <article className="card p-5"><h2 className="mb-3 font-bold">Últimos consumos</h2>
        {usage.data?.length?<ul>{usage.data.map(u=><li key={u.id}>{u.metric}: {u.quantity} {u.unit}</li>)}</ul>:<p>Sin consumo registrado.</p>}
      </article>
    </section>}
    {section==='whatsapp'&&<section id="whatsapp-inbox" className="card space-y-3 p-6">
      <h2 className="text-xl font-bold">Mensajes recibidos · WhatsApp</h2>
      <Link className="inline-block rounded border px-3 py-2" href={'/workspace/whatsapp?org='+selectedId}>Abrir conversaciones</Link>
      <p className="text-sm">Bandeja de solo lectura. No se envían respuestas automáticas.</p>
      {inbound.data?.length?<ul className="space-y-3">{inbound.data.map(message=><li key={message.id} className="rounded border p-3">
        <p className="text-sm font-semibold">{message.sender_wa_id} · {message.message_type} · {new Date(message.received_at).toLocaleString('es-MX')}</p>
        <p className="whitespace-pre-wrap break-words text-sm">{message.text_body??'Mensaje no textual: solo se conserva su tipo.'}</p>
      </li>)}</ul>:<p>Aún no hay mensajes recibidos.</p>}
    </section>}
    {editable && section==='publications' && <PublicationManagement org={selectedId} feedback={params.publication} month={params.month} />}
    {editable && section==='networks' && <div id="settings"><IntegrationManagement org={selectedId} feedback={params.integration} /></div>}
    {editable && section==='business' && <MemberManagement organizationId={selectedId} actorRole={membership.role} />}
    <form action="/auth/signout" method="post"><button className="rounded border px-4 py-2 text-sm">Cerrar sesión</button></form>
  </main></div>;
}
