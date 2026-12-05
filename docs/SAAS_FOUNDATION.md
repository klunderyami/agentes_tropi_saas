# Fundación SaaS — Agentes Tropi

## Base de datos activa de este repositorio

- Proyecto Supabase: **klunder-ai-business** (`lldxwtocjgqyhvwaozji`).
- URL pública: `https://lldxwtocjgqyhvwaozji.supabase.co`.
- Cuenta conectada: **yami**.
- Es un proyecto separado de la base de datos original de Tropicaña.
- La base ya tenía un esquema SaaS, funciones RPC y migraciones; **no** debe inicializarse con el bootstrap alternativo.

## Migraciones

El directorio `supabase/migrations/` reproduce las versiones aplicadas a **klunder-ai-business**:
`20261113180000`, `20261113181000`, `20261114014556`,
`20261115090000`, `20261115091000`, `20261115092000`,
`20261205155337`, `20261205160101`, `20261205160214`.

Las seis primeras se recuperaron del historial de migraciones **ya aplicadas**. La séptima (`adapt_klunder_ai_business_phase1`) añade la base empresarial compatible; la octava corrige el tipo del correo al listar miembros y la novena consolida políticas RLS de lectura. Todas están aplicadas y versionadas con su versión remota.

Los archivos antiguos que daban por supuesta otra estructura se preservaron en
`supabase/reference/fresh_schema_only/` para consulta histórica, **fuera de la ruta ejecutable**.

**No ejecutar el bootstrap alternativo contra este proyecto**. No usar la base original de Tropicaña.

## Esquema y permisos

- `organizations`: organizaciones ya existentes en el esquema original del proyecto Supabase.
- `organization_members`: roles **owner**, **admin**, **worker** (colaborador).
- `profiles`: metadatos de cuenta, generados mediante trigger de autenticación.
- `business_profiles`: perfil específico de empresa, modificable solo por owner/admin.
- `agent_catalog`: 35 agentes SaaS con `external_code`, `tier` y `module`; 10 incluidos y 25 premium. Otros dos registros preexistentes siguen intactos.
- `organization_agent_entitlements`: autorizaciones de acceso, de solo lectura para el cliente y aisladas mediante RLS.
- `agent_runs` y `usage_events`: existentes; la nueva clave foránea compuesta impide registrar consumo de otra organización.

La creación de empresa se realiza con `public.create_organization`, que comprueba `auth.uid()` y agrega la membresía owner. Un trigger instala perfil empresarial y diez accesos incluidos. La autenticación crea el perfil de usuario, pero no crea automáticamente una empresa.

El panel utiliza el **cliente SSR de la sesión** sujeto a RLS, no una clave de servicio. El panel anterior `/admin` permanece aislado mediante redirección a `/workspace`. Los agentes beta **no ejecutan IA**; el motor es una fase posterior.

## Configuración

`NEXT_PUBLIC_SUPABASE_URL=https://lldxwtocjgqyhvwaozji.supabase.co`

`NEXT_PUBLIC_SUPABASE_ANON_KEY=` clave pública **publishable** habilitada del mismo proyecto, obtenida en Supabase y configurada solo en `.env.local` o variables de despliegue. Nunca usar la clave `service_role` en variables públicas.

Configurar en Supabase Auth la URL de sitio y permitir `/auth/callback` en desarrollo/despliegue; mantener confirmación por correo. Las invitaciones a usuarios aún no registrados corresponden a la Fase 2.

## Pruebas completadas

Pruebas SQL transaccionales exitosas y revertidas:
1. Creación de empresas y asignación de perfil/10 permisos incluidos.
2. Rechazo de referencias de consumo a ejecuciones de otro tenant.
3. Acceso de usuario A solo a datos A, sin lectura ni escritura en datos B.
4. RPC autenticada de creación de empresa y rol owner.
5. RPC para agregar, listar, cambiar rol y retirar miembros de una organización; se corrigió un problema de conversión `varchar` a `text` detectado durante la prueba.
6. Revalidación RLS después de consolidar políticas. El analizador de rendimiento reporta cero advertencias.

**Pendientes:** TypeScript/Next build del código Fase 1 (validación local agrupada al final); pruebas de navegador y flujos reales Auth; revisión final de nueve advertencias de linter heredadas por funciones `SECURITY DEFINER`. No se alteraron ni deshabilitaron funciones RPC anteriores sin reemplazo y análisis de permisos.

No hay migraciones pendientes de aplicar para la Fase 1 en este proyecto.
