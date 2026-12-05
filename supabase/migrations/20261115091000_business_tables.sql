-- Recovered from the applied schema_migrations history in klunder-ai-business.
-- Preserve applied migration versions for deterministic future setup.

-- Fase 1: tablas empresariales que faltaban y ampliación de las existentes.
-- Aplicar DESPUÉS de 20261115090000_platform_roles.sql.
--
-- Regla de escritura: el cliente solo recibe SELECT. Toda escritura pasa por
-- funciones SECURITY DEFINER auditadas o por operaciones de servidor.

create table public.subscription_plans (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9_-]{1,31}$'),
  name text not null,
  description text not null default '',
  price_cents integer check (price_cents is null or price_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  billing_interval text not null default 'month'
    check (billing_interval in ('month', 'year')),
  limits jsonb not null default '{}'::jsonb,
  features jsonb not null default '[]'::jsonb,
  is_public boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
)
;

create table public.agent_catalog (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  name text not null,
  description text not null default '',
  category text not null
    check (category in ('ventas', 'marketing', 'atencion', 'administrativo', 'analisis', 'personalizado')),
  status text not null default 'draft'
    check (status in ('draft', 'beta', 'active', 'retired')),
  min_plan_key text references public.subscription_plans(key),
  version text not null default '1.0.0',
  config_schema jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
)
;

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plan_key text not null references public.subscription_plans(key),
  status text not null default 'trialing'
    check (status in ('trialing', 'active', 'past_due', 'canceled', 'incomplete', 'paused')),
  provider text not null default 'manual'
    check (provider in ('manual', 'stripe', 'mercadopago')),
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_subscription_id)
)
;

create unique index subscriptions_one_current_per_org
  on public.subscriptions (organization_id)
  where status in ('trialing', 'active', 'past_due', 'incomplete', 'paused')
;

create table public.usage_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  metric text not null check (char_length(metric) between 2 and 64),
  quantity numeric(14, 4) not null default 1 check (quantity >= 0),
  unit text not null default 'count' check (char_length(unit) between 1 and 24),
  agent_run_id uuid references public.agent_runs(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
)
;

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 3 and 120),
  entity_type text not null default '' check (char_length(entity_type) <= 64),
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
)
;

create index subscriptions_org_idx on public.subscriptions (organization_id)
;

create index usage_events_org_occurred_idx on public.usage_events (organization_id, occurred_at desc)
;

create index usage_events_org_metric_idx on public.usage_events (organization_id, metric, occurred_at desc)
;

create index audit_events_org_created_idx on public.audit_events (organization_id, created_at desc)
;

create index audit_events_actor_idx on public.audit_events (actor_user_id, created_at desc)
;

-- Catálogo comercial provisional. Los precios quedan nulos hasta que el
-- propietario los defina; la Fase 4 no habilitará cobros reales.
insert into public.subscription_plans
  (key, name, description, price_cents, currency, billing_interval, limits, features, is_public, sort_order)
values
  (
    'basico',
    'Básico',
    'Para emprendedores y pequeños negocios que empiezan a automatizar.',
    null,
    'USD',
    'month',
    '{"max_agents": 2, "max_members": 3, "max_runs_per_month": 500, "max_integrations": 1}'::jsonb,
    '["2 agentes activos", "500 ejecuciones mensuales", "3 usuarios", "1 integración", "Historial de ejecuciones"]'::jsonb,
    true,
    1
  ),
  (
    'profesional',
    'Profesional',
    'Para empresas que necesitan automatizar ventas y atención con más capacidad.',
    null,
    'USD',
    'month',
    '{"max_agents": 5, "max_members": 10, "max_runs_per_month": 3000, "max_integrations": 4}'::jsonb,
    '["5 agentes activos", "3.000 ejecuciones mensuales", "10 usuarios", "4 integraciones", "Estadísticas y reportes"]'::jsonb,
    true,
    2
  ),
  (
    'empresarial',
    'Empresarial',
    'Para organizaciones con operaciones avanzadas y mayor volumen.',
    null,
    'USD',
    'month',
    '{"max_agents": 20, "max_members": 50, "max_runs_per_month": 20000, "max_integrations": 20}'::jsonb,
    '["20 agentes activos", "20.000 ejecuciones mensuales", "50 usuarios", "20 integraciones", "Soporte prioritario"]'::jsonb,
    true,
    3
  )
on conflict (key) do nothing
;

-- Solo los dos agentes que se implementarán de verdad en la Fase 3.
insert into public.agent_catalog
  (key, name, description, category, status, min_plan_key, version, config_schema, sort_order)
values
  (
    'faq_chatbot',
    'Chatbot de preguntas frecuentes',
    'Responde consultas frecuentes con la información autorizada por la empresa.',
    'atencion',
    'active',
    'basico',
    '1.0.0',
    '{"type": "object", "required": ["business_name"], "properties": {"business_name": {"type": "string"}, "tone": {"type": "string"}, "faq": {"type": "array", "items": {"type": "string"}}}}'::jsonb,
    10
  ),
  (
    'sales_assistant',
    'Asistente comercial de ventas',
    'Ayuda a responder consultas comerciales y a preparar respuestas de venta.',
    'ventas',
    'active',
    'profesional',
    '1.0.0',
    '{"type": "object", "required": ["business_name"], "properties": {"business_name": {"type": "string"}, "tone": {"type": "string"}, "products": {"type": "array", "items": {"type": "string"}}}}'::jsonb,
    20
  )
on conflict (key) do nothing
;

-- Ampliación del historial de ejecuciones para el motor de la Fase 3.
alter table public.agent_runs
  add column trigger_source text not null default 'manual'
    check (trigger_source in ('manual', 'scheduled', 'webhook', 'api')),
  add column input jsonb not null default '{}'::jsonb,
  add column output jsonb,
  add column error_code text,
  add column error_message text,
  add column attempts integer not null default 0 check (attempts >= 0),
  add column max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  add column started_at timestamptz,
  add column scheduled_for timestamptz,
  add column requested_by uuid references auth.users(id) on delete set null,
  add column tokens_input integer check (tokens_input is null or tokens_input >= 0),
  add column tokens_output integer check (tokens_output is null or tokens_output >= 0),
  add column cost_usd numeric(12, 6) check (cost_usd is null or cost_usd >= 0),
  add column idempotency_key text,
  add column updated_at timestamptz not null default now()
;

create unique index agent_runs_idempotency_idx
  on public.agent_runs (organization_id, idempotency_key)
  where idempotency_key is not null
;

-- Ampliación de agentes contratados por cada empresa.
-- La tabla estaba vacía; si tuviera filas, sus agent_key deben existir en el catálogo.
alter table public.organization_agents
  add column display_name text,
  add column description text not null default '',
  add column schedule_cron text,
  add column schedule_enabled boolean not null default false,
  add column last_run_at timestamptz,
  add column created_by uuid references auth.users(id) on delete set null,
  add column updated_at timestamptz not null default now()
;

alter table public.organization_agents
  add constraint organization_agents_catalog_fk
  foreign key (agent_key) references public.agent_catalog(key)
;

create trigger subscription_plans_set_updated_at
before update on public.subscription_plans
for each row execute function public.set_updated_at()
;

create trigger agent_catalog_set_updated_at
before update on public.agent_catalog
for each row execute function public.set_updated_at()
;

create trigger subscriptions_set_updated_at
before update on public.subscriptions
for each row execute function public.set_updated_at()
;

create trigger organization_agents_set_updated_at
before update on public.organization_agents
for each row execute function public.set_updated_at()
;

create trigger agent_runs_set_updated_at
before update on public.agent_runs
for each row execute function public.set_updated_at()
;

alter table public.subscription_plans enable row level security
;

alter table public.agent_catalog enable row level security
;

alter table public.subscriptions enable row level security
;

alter table public.usage_events enable row level security
;

alter table public.audit_events enable row level security
;

-- Catálogo global: visible para cualquier usuario autenticado.
create policy subscription_plans_read_public on public.subscription_plans
for select to authenticated
using (is_public or public.is_platform_admin())
;

create policy agent_catalog_read_available on public.agent_catalog
for select to authenticated
using (status in ('active', 'beta') or public.is_platform_admin())
;

-- Suscripciones y facturación: solo propietario/administrador y superadministrador.
create policy subscriptions_read_managers on public.subscriptions
for select to authenticated
using (
  public.is_platform_admin()
  or public.has_org_role(organization_id, array['owner', 'admin']::text[])
)
;

-- Consumo: cualquier miembro puede consultar el consumo de su empresa.
create policy usage_events_read_members on public.usage_events
for select to authenticated
using (public.is_platform_admin() or public.is_org_member(organization_id))
;

-- Auditoría: propietario/administrador de la empresa y superadministrador.
create policy audit_events_read_managers on public.audit_events
for select to authenticated
using (
  public.is_platform_admin()
  or (
    organization_id is not null
    and public.has_org_role(organization_id, array['owner', 'admin']::text[])
  )
)
;

-- El cliente solo puede leer; toda escritura es de servidor.
revoke all privileges on table
  public.subscription_plans,
  public.agent_catalog,
  public.subscriptions,
  public.usage_events,
  public.audit_events
from anon, authenticated
;

grant select on table
  public.subscription_plans,
  public.agent_catalog,
  public.subscriptions,
  public.usage_events,
  public.audit_events
to authenticated
;
