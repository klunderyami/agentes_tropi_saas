# Fase A — Auditoría funcional

Fecha: 2026-12-10 · Rama base: `main` @ `b063ede` · Rama de trabajo: `feature/claude-functional-phases`

## Método

- Lectura completa de `src/`, `middleware.ts`, `supabase/migrations/` (31 archivos), `supabase/tests/`, `.github/workflows/`, `.env.example` y `docs/`.
- `npm ci`, `npm run typecheck` (sin errores) y `npm audit` (0 vulnerabilidades) sobre `main`.
- **Las 31 migraciones existentes se aplicaron completas** sobre Postgres embebido (PGlite 0.3 + `pgcrypto`) con stubs mínimos de `auth`, `storage` y roles de Supabase. Este arnés se incorpora en `tests/db/` (Fase I).

Clasificación: **Implementada** (funciona de punta a punta en código), **Parcial** (existe pero falta una pieza para operar), **Pendiente** (no existe), **Bloqueada** (depende de credenciales, decisiones comerciales o del módulo reservado a ChatGPT).

## Inventario funcional

| Área | Estado | Evidencia y observaciones |
|---|---|---|
| Autenticación SSR (Supabase) | Implementada | `middleware.ts`, `src/lib/supabase/server.ts`, `auth/callback`. |
| Multiempresa y RLS | Implementada | Políticas por `organization_id`, helpers `is_org_member`/`has_org_role` con empresa activa, funciones privilegiadas en esquema `private`, `revoke … from public,anon,authenticated` en RPC de servidor. |
| Catálogo de 35 agentes (10 incluidos, 25 premium) | Implementada | `agent_catalog` + `organization_agent_entitlements`; los 10 incluidos se asignan por trigger. |
| Motor de agentes (texto) | Implementada | `lib/agents/orchestrator.ts`: reserva atómica (`reserve_manual_agent_run`), idempotencia por clave, límite técnico de 20 ejecuciones/24 h por empresa, cierre atómico con `usage_events`. Proveedor: Cloudflare Workers AI (`runWorkersAI`, `max_tokens: 1024`). |
| Personalización de agentes | Implementada | Tono, objetivos, instrucciones y habilitación (`configure_workspace_agent`). |
| Historial de ejecuciones | Implementada (básica) | Lista de 20 ejecuciones con texto plano; sin renderizado estructurado. |
| Memoria | Implementada | Opcional, últimas 5 ejecuciones exitosas del mismo usuario. |
| Colaboración entre agentes | Parcial | `handoff.ts` permite usar un resultado previo como contexto en la misma ejecución. No hay transferencia persistente, instrucciones separadas, recursos asociados ni historial de colaboración. |
| Resultados profesionales | Parcial | `AgentResult` interpreta Markdown (secciones, tablas, tarjetas día/texto). No hay esquema estructurado ni validación; sin vistas analíticas o técnicas; sin copiar/descargar. |
| Centro de Publicaciones | Parcial | Borradores, aprobación, programación, cancelación, calendario mensual, reserva anti-duplicado (`reserve_facebook_publication` + estado `uncertain`). **Falta**: edición de borradores, invalidación de aprobación al modificar, zona horaria explícita, vista previa, imágenes desde biblioteca. |
| Publicación real Facebook | Bloqueada | Detrás de `FACEBOOK_PUBLISH_ENABLED`. Ver riesgos R1–R4. |
| Publicación Instagram | Parcial / Bloqueada | Funciones de contenedor en `instagram-publish.ts`, pero no conectadas al ejecutor ni al cron. |
| Integraciones Meta (OAuth) | Parcial | Flujo con `state` firmado, cifrado AES-256-GCM, selección de página. Faltan permisos de publicación y token de larga duración (R2, R3). |
| WhatsApp entrante / borradores / envío | Implementada (envío desactivado) | Webhook firmado, ingesta idempotente, borradores revisables, ventana de 24 h, envío detrás de `WHATSAPP_SEND_ENABLED`. Ver R1. |
| Almacenamiento multimedia | Parcial | Bucket privado `publication-media` (solo JPEG ≤ 900 KB por acción, ligado a un borrador de Instagram). No hay biblioteca reutilizable, PNG/WebP, dimensiones, duplicados ni consumo. |
| Visión / generación de imágenes | Pendiente | No existen adaptadores. |
| Creative Studio | Pendiente | No existe. |
| Planes, cobros, cuotas | Bloqueada (reservado a ChatGPT) | Tablas `subscription_plans`, `usage_events`; botón "Contratación próximamente". **No se toca en esta rama.** |
| Componentes visuales | Implementada | Clases `card`, `tropi-*`, `btn-primary`; paleta índigo/violeta. Se reutilizan. |
| Estados de ejecución y errores | Implementada | `queued/running/succeeded/failed/cancelled`; códigos de error genéricos al usuario. |
| CI | Parcial | Typecheck + build + audit. No ejecuta pruebas SQL ni unitarias. |

## Riesgos detectados (fuera del alcance de esta rama, no corregidos)

Se documentan para no interferir con el trabajo en `main`:

- **R1 — Middleware bloquea webhooks y cron.** `middleware.ts` solo marca como públicas `/login`, `/auth/callback`, `/auth/signout`. `POST /api/webhooks/whatsapp` (Meta) y `GET /api/cron/publications` llegan sin cookie y reciben redirección 307 a `/login`. Corrección sugerida: excluir `/api/webhooks/` y `/api/cron/` (ya se autentican con HMAC y `CRON_SECRET`).
- **R2 — Permisos OAuth insuficientes.** Se solicitan `pages_show_list,pages_read_engagement,instagram_basic`. Publicar requiere `pages_manage_posts`; Instagram requiere `instagram_content_publish`.
- **R3 — Token de corta duración.** `exchangeMetaCode` no intercambia por token de larga duración (`fb_exchange_token`) antes de `me/accounts`; los tokens de página caducan pronto.
- **R4 — Formato de `META_GRAPH_API_VERSION` inconsistente.** `meta-oauth.ts` normaliza `21.0 → v21.0`; `facebook-publish.ts`, `verify.ts`, `instagram-publish.ts` y `whatsapp/send.ts` exigen `v21.0`.
- **R5 — Cron sin programar.** No existe `vercel.json` con `crons`.
- **R6 — `.env.example` desactualizado.** Faltan `CRON_SECRET`, `FACEBOOK_PUBLISH_ENABLED`, `PUBLICATION_CRON_ENABLED`, `INSTAGRAM_PUBLISH_ENABLED`, `INSTAGRAM_MEDIA_ORIGIN`; sobran variables heredadas del CLI.
- **R7 — `/admin`** es el demo monocliente con datos simulados; el middleware lo redirige a `/workspace` para usuarios autenticados.

## Decisiones derivadas para esta rama

1. No se modifica el proveedor ni el modelo de texto en producción; los nuevos adaptadores envuelven `runWorkersAI` sin cambiarlo.
2. Toda función que consuma IA adicional (visión, generación de imágenes, Creative Studio automatizado) pasa por `src/lib/commercial/authorization.ts`, que **deniega** mientras ChatGPT no registre el servicio de autorización.
3. La subida a la biblioteca no consume IA; usa un **tope técnico** documentado (no comercial) para evitar abuso de almacenamiento.
4. Las migraciones nuevas son aditivas y se prueban en PGlite; no se aplican a ningún proyecto Supabase.
