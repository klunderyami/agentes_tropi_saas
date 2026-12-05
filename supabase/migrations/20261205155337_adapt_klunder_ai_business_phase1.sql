-- Phase 1: adapt the already-existing klunder-ai-business schema. Not the separate empty-schema bootstrap.
-- No existing tables/functions are dropped. Do NOT apply 20261126000100 on this project.
begin;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 full_name text,
 avatar_url text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name,avatar_url) on public.profiles to authenticated;
create policy "profiles_self_read" on public.profiles for select to authenticated using (id=(select auth.uid()));
create policy "profiles_self_update" on public.profiles for update to authenticated using (id=(select auth.uid())) with check (id=(select auth.uid()));

create or replace function private.saas_init_profile()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 insert into public.profiles(id,full_name)
 values(new.id,left(coalesce(nullif(new.raw_user_meta_data->>'full_name',''),split_part(coalesce(new.email,''),'@',1),'Mi perfil'),120))
 on conflict(id) do nothing;
 return new;
end; $$;
revoke all on function private.saas_init_profile() from public, anon, authenticated;
create trigger saas_user_profile_created after insert on auth.users
for each row execute function private.saas_init_profile();

create table if not exists public.business_profiles (
 organization_id uuid primary key references public.organizations(id) on delete cascade,
 business_name text not null,
 industry text,
 description text,
 website_url text,
 country_code text not null default 'MX',
 timezone text not null default 'America/Mexico_City',
 brand_voice text,
 target_audience text,
 products_services jsonb not null default '[]'::jsonb check(jsonb_typeof(products_services)='array'),
 goals jsonb not null default '[]'::jsonb check(jsonb_typeof(goals)='array'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.business_profiles enable row level security;
revoke all on public.business_profiles from public,anon,authenticated;
grant select on public.business_profiles to authenticated;
grant update(business_name,industry,description,website_url,country_code,timezone,brand_voice,target_audience,products_services,goals) on public.business_profiles to authenticated;
create policy "business_profiles_members_read" on public.business_profiles for select to authenticated
using (public.is_org_member(organization_id));
create policy "business_profiles_managers_update" on public.business_profiles for update to authenticated
using(public.has_org_role(organization_id,array['owner','admin']))
with check(public.has_org_role(organization_id,array['owner','admin']));

-- Keep the previous catalog primary key and permissible category values unchanged.
alter table public.agent_catalog add column if not exists external_code text;
alter table public.agent_catalog add column if not exists module text;
alter table public.agent_catalog add column if not exists tier text not null default 'premium';
alter table public.agent_catalog add constraint agent_catalog_tier_saas_check check (tier in ('included','premium'));
create unique index if not exists agent_catalog_external_code_idx on public.agent_catalog(external_code) where external_code is not null;
insert into public.agent_catalog(key,name,description,category,module,tier,external_code,status,sort_order) values
('agt_neg_cp','Copy Principal de Conversión','Mensajes y textos orientados a conversión.','ventas','Negocio','premium','AGT-NEG-CP','beta',1),
('agt_neg_lp','Arquitecto de Landing Page','Estructura y contenido de páginas de aterrizaje.','ventas','Negocio','premium','AGT-NEG-LP','beta',2),
('agt_neg_ca','Comercial / CRM de Leads','Prospección, clasificación y seguimiento comercial.','ventas','Negocio','premium','AGT-NEG-CA','beta',3),
('agt_neg_wt','Asistente de Ventas por WhatsApp','Asistencia comercial y conversaciones de cierre.','ventas','Negocio','included','AGT-NEG-WT','beta',4),
('agt_neg_pc','Estratega de Negocio y Plan Comercial','Planificación comercial, promociones y estrategia.','ventas','Negocio','included','AGT-NEG-PC','beta',5),
('agt_neg_fg','Funnel Growth / Embudos','Diseño y optimización de embudos.','ventas','Negocio','premium','AGT-NEG-FG','beta',6),
('agt_soc_vh','Video Hooks','Hooks para TikTok, Reels y video corto.','marketing','Social','premium','AGT-SOC-VH','beta',7),
('agt_soc_ir','Estratega de Instagram Reels','Estrategia y guiones para Reels.','marketing','Social','premium','AGT-SOC-IR','beta',8),
('agt_soc_sc','Creador de Stories','Historias y secuencias para redes.','marketing','Social','premium','AGT-SOC-SC','beta',9),
('agt_soc_sw','Redactor Social','Redacción de publicaciones sociales.','marketing','Social','premium','AGT-SOC-SW','beta',10),
('agt_soc_ps','Planificador de Redes Sociales','Calendario y cadencia de publicaciones.','marketing','Social','included','AGT-SOC-PS','beta',11),
('agt_soc_md','Community Manager','Moderación y respuestas de comunidad.','marketing','Social','included','AGT-SOC-MD','beta',12),
('agt_ads_ma','Estratega de Marketing y Meta Ads','Estrategia de marketing y campañas Meta.','marketing','Ads','included','AGT-ADS-MA','beta',13),
('agt_ads_ga','Generador de Anuncios','Estructura y copy de anuncios.','marketing','Ads','included','AGT-ADS-GA','beta',14),
('agt_ads_al','Analista de Resultados y ROAS','Análisis de leads, conversiones y retorno.','marketing','Ads','included','AGT-ADS-AL','beta',15),
('agt_ads_ca','Diseñador Creativo Publicitario','Conceptos y briefs creativos.','marketing','Ads','included','AGT-ADS-CA','beta',16),
('agt_ads_mz','Segmentación por Zonas','Segmentación geográfica y audiencias locales.','marketing','Ads','premium','AGT-ADS-MZ','beta',17),
('agt_eng_tc','Especialista en Configuración Técnica','Configuración de herramientas y automatizaciones.','personalizado','Ingeniería','premium','AGT-ENG-TC','beta',18),
('agt_eng_as','Especialista en Automatización','Diseño de automatizaciones e integraciones.','personalizado','Ingeniería','premium','AGT-ENG-AS','beta',19),
('agt_eng_wa','Desarrollador WhatsApp Cloud API','Integraciones WhatsApp.','personalizado','Ingeniería','premium','AGT-ENG-WA','beta',20),
('agt_eng_fm','Especialista en Formularios y Scripts','Formularios, validación y scripts.','personalizado','Ingeniería','premium','AGT-ENG-FM','beta',21),
('agt_eng_co','Diseñador Conversacional','Flujos y experiencias conversacionales.','personalizado','Ingeniería','premium','AGT-ENG-CO','beta',22),
('agt_eng_wd','Desarrollador Web / Landing','Arquitectura y desarrollo web.','personalizado','Ingeniería','premium','AGT-ENG-WD','beta',23),
('agt_con_cc','Creador de Contenido','Ideas y piezas de contenido para marca.','marketing','Contenido','included','AGT-CON-CC','beta',24),
('agt_con_cv','Guionista de Video','Guiones audiovisuales y videos cortos.','marketing','Contenido','included','AGT-CON-CV','beta',25),
('agt_con_ha','Historias y Storytelling','Narrativa de marca y storytelling.','marketing','Contenido','premium','AGT-CON-HA','beta',26),
('agt_con_rp','Especialista de Producto y Recetas','Fichas y contenidos de producto.','marketing','Contenido','premium','AGT-CON-RP','beta',27),
('agt_con_ck','Diseñador de Campañas y Kits','Campañas promocionales y paquetes.','marketing','Contenido','premium','AGT-CON-CK','beta',28),
('agt_con_vm','Estratega de Distribución de Video','Distribución y adaptación de video marketing.','marketing','Contenido','premium','AGT-CON-VM','beta',29),
('agt_seo_sa','Auditor SEO Técnico','Auditoría SEO y detección de problemas técnicos.','marketing','SEO','premium','AGT-SEO-SA','beta',30),
('agt_seo_cs','Estratega de Contenido SEO','Planificación de contenidos orgánicos.','marketing','SEO','premium','AGT-SEO-CS','beta',31),
('agt_seo_ps','Especialista en Page Speed','Rendimiento y Core Web Vitals.','marketing','SEO','premium','AGT-SEO-PS','beta',32),
('agt_seo_cp','Especialista en Google Business Profile','Optimización de presencia local.','marketing','SEO','premium','AGT-SEO-CP','beta',33),
('agt_seo_fq','Especialista en FAQ y Schema','Datos estructurados y respuestas frecuentes.','marketing','SEO','premium','AGT-SEO-FQ','beta',34),
('agt_seo_gg','Especialista en SEO Local y Mapas','SEO geográfico y presencia en mapas.','marketing','SEO','premium','AGT-SEO-GG','beta',35)
on conflict(key) do update set name=excluded.name,description=excluded.description,category=excluded.category,module=excluded.module,tier=excluded.tier,external_code=excluded.external_code,sort_order=excluded.sort_order;

create table if not exists public.organization_agent_entitlements (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 agent_key text not null references public.agent_catalog(key),
 source text not null check(source in ('included','subscription','one_time_purchase','admin_grant')),
 starts_at timestamptz not null default now(),
 expires_at timestamptz,
 created_at timestamptz not null default now(),
 primary key(organization_id,agent_key),
 check(expires_at is null or expires_at>starts_at)
);
create index if not exists organization_agent_entitlements_agent_idx on public.organization_agent_entitlements(agent_key);
alter table public.organization_agent_entitlements enable row level security;
revoke all on public.organization_agent_entitlements from public,anon,authenticated;
grant select on public.organization_agent_entitlements to authenticated;
create policy "org_agent_entitlements_members_read" on public.organization_agent_entitlements for select to authenticated
using(public.is_org_member(organization_id));

create or replace function private.saas_initialize_organization()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 insert into public.business_profiles(organization_id,business_name)
 values(new.id,new.name) on conflict(organization_id) do nothing;
 insert into public.organization_agent_entitlements(organization_id,agent_key,source)
 select new.id,a.key,'included' from public.agent_catalog a
 where a.tier='included' and a.status in ('beta','active')
 on conflict(organization_id,agent_key) do nothing;
 return new;
end; $$;
revoke all on function private.saas_initialize_organization() from public,anon,authenticated;
create trigger saas_organization_initialized after insert on public.organizations
for each row execute function private.saas_initialize_organization();

insert into public.business_profiles(organization_id,business_name)
select id,name from public.organizations on conflict(organization_id) do nothing;
insert into public.organization_agent_entitlements(organization_id,agent_key,source)
select o.id,a.key,'included' from public.organizations o cross join public.agent_catalog a
where a.tier='included' and a.status in ('beta','active')
on conflict(organization_id,agent_key) do nothing;
insert into public.profiles(id,full_name)
select id,left(coalesce(nullif(raw_user_meta_data->>'full_name',''),split_part(coalesce(email,''),'@',1),'Mi perfil'),120)
from auth.users on conflict(id) do nothing;

-- An accounting record may never reference a run belonging to another tenant.
alter table public.agent_runs add constraint agent_runs_id_org_unique unique (id,organization_id);
alter table public.usage_events add constraint usage_events_run_same_org_fk
foreign key(agent_run_id,organization_id) references public.agent_runs(id,organization_id);
commit;
