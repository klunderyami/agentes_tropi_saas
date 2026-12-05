# Fase 2 — Autenticación, usuarios, administración global y seguridad

Estado de implementación: **funcionalidad principal aplicada en Supabase y GitHub; pendiente validación de compilación y aceptación por navegador**.

## Infraestructura y alcance

- Repositorio exclusivo: `klunderyami/agentes_tropi_saas`, rama `main`.
- Proyecto Supabase activo: `klunder-ai-business` (`lldxwtocjgqyhvwaozji`).
- No se ha modificado la base de datos original de Tropicaña ni repositorios de otros proyectos.
- La cuenta verificada `yamilethklunder@gmail.com` es la **única** superadministradora registrada. Un índice único impide insertar una segunda fila de superadministrador.
- No se introducen claves de servicio en los clientes o en el repositorio.

## Flujos implementados

1. **Registro e inicio de sesión.** Registro con contraseña mínima de 12 caracteres, confirmación por correo de Supabase, acceso autenticado a `/workspace`. Las cuentas existentes pueden conservar contraseñas previas de longitud distinta.
2. **Recuperación de contraseña.** Solicitud en `/login`, enlace hacia `/auth/callback?type=recovery`, pantalla `/auth/reset-password`, contraseña de 12 caracteres y cierre de sesión posterior.
3. **Equipo y roles.** `owner`, `admin` y `worker`; propietarios administran trabajadores y administradores, administradores únicamente trabajadores, y los propietarios no pueden ser removidos mediante los RPC.
4. **Invitaciones seguras.** Crear, consultar, revocar y aceptar invitaciones por correo electrónico **confirmado**; expiración de 14 días; coincidencia exacta del correo de la cuenta autenticada; comprobación de estado de empresa y rol en SQL; aceptación transaccional que crea la membresía y registra auditoría.
5. **Administración global.** `/platform` y `/platform/organizations/[id]`; empresas, estados, directorio de usuarios, agentes, permisos, actividad, consumo, equipo e historial. Todas las vistas verifican `is_platform_admin` desde Supabase.
6. **Suspensión efectiva.** Al suspender una empresa, `is_org_member` y `has_org_role` deniegan permisos operativos, las políticas RLS ocultan sus perfiles, entitlements y demás recursos a miembros normales y los RPC de equipo e invitaciones impiden escrituras. La empresa suspendida aún puede ver su estado; la superadministradora conserva capacidad de inspección y reactivación.
7. **Auditoría.** Se registran altas y cambios de usuarios, invitaciones, cambios de estado y accesos a las pantallas globales. El panel enseña los eventos recientes. Los registros de autenticación de Supabase Auth se consultan separadamente en la consola de Supabase.

**Aviso sobre correos de invitación:** crear una invitación no envía aún un correo automático. El responsable debe comunicar al destinatario que se registre o inicie sesión con el correo invitado. Para envío automático posterior hace falta configurar el proveedor de correo y las plantillas; no se presentan invitaciones como enviadas si no se enviaron.

## Seguridad SQL

Las nueve funciones del esquema `public` que antes se ejecutaban con `SECURITY DEFINER` ahora tienen envoltorios `SECURITY INVOKER`. Las implementaciones privilegiadas residen en `private`, un esquema no expuesto a la API, y conservan verificaciones de `auth.uid()`, organización y rol. Los permisos `EXECUTE` anónimos y de `PUBLIC` se revocaron donde corresponde.

Las migraciones aplicadas en Supabase se sincronizaron bajo `supabase/migrations/`:

- `20261205165947_enforce_active_tenant_access_phase2.sql`
- `20261205170005_preserve_suspension_status_visibility.sql`
- `20261205170116_move_privileged_functions_to_private_schema.sql`
- `20261205170225_verified_email_organization_invitations.sql`
- `20261205170310_owner_global_visibility_and_user_directory.sql`
- `20261205170553_audit_platform_owner_access.sql`
- `20261205170825_enforce_single_platform_owner.sql`

## Verificación ejecutada en Supabase

Prueba SQL transaccional repetible: [`supabase/tests/phase2_tenant_security.sql`](../supabase/tests/phase2_tenant_security.sql). Se ejecutó contra el proyecto conectado y devolvió `PASS: verified invitation, membership, suspension and rollback`.

- Miembro activo: lee su organización y sus permisos.
- Miembro suspendido: no lee perfil ni entitlements; sí puede identificar que su empresa está suspendida.
- Superadministradora: conserva consulta global incluso cuando una empresa está suspendida.
- Invitación: un tercero con otro correo no puede aceptarla; un usuario con correo confirmado sí puede aceptarla y recibe su membresía.
- Acceso global: usuario ordinario no puede listar todas las cuentas ni registrar un acceso de superadministradora.
- Se impide agregar una segunda superadministradora mediante índice único.
- Migraciones verificadas en el historial remoto. Las pruebas que cambiaban datos se realizaron en **transacciones con ROLLBACK**: Tropicaña sigue activa y mantiene su única membresía real.
- Auditorías SQL: las **nueve advertencias de funciones privilegiadas fueron eliminadas**; las comprobaciones de rendimiento y salud no devolvieron advertencias.

## Limitaciones y validación necesaria para cierre formal

1. **Supabase Auth:** permanece el aviso `Leaked Password Protection Disabled`. La documentación de Supabase indica que la protección contra contraseñas filtradas está disponible en **Pro o superior**. La organización vinculada actualmente está en el plan **Free**. No se ha contratado otro plan ni creado gasto. Ver: https://supabase.com/docs/guides/auth/password-security
2. **CI:** GitHub Actions continúa con ejecuciones fallidas sin pasos iniciados; la cuenta había mostrado bloqueo por facturación. Esos resultados **no son evidencia de un fallo de compilación del código**, pero tampoco permiten darla por aprobada.
3. **Build y navegador:** las nuevas pantallas de la Fase 2 aún requieren ejecución de `npm ci --no-audit --no-fund`, `npm run typecheck`, `npm audit --audit-level=high`, `npm run build`, y aceptación real de alta/confirmación, recuperar contraseña, invitaciones, roles, suspensión con una empresa de prueba y retorno de acceso.
4. **Correos:** entrega automática de invitaciones depende de un servicio de correo configurado. La aceptación por correo verificado sí está disponible mediante la interfaz.
5. **Publicación:** el desarrollo se ha sincronizado a `main`, no se afirma despliegue de producción.

No realizar pruebas de suspensión con Tropicaña en una sesión de usuario real: crear una empresa de ensayo y validar allí primero. Si un test falla, no declarar cerrada la fase ni iniciar la Fase 3.
