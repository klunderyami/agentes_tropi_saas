# Fase 1 — Validación local y funcional

**Estado:** backend remoto aplicado; validación local de Next.js pendiente a petición de la propietaria.

## Proyecto y entorno
- GitHub: `klunderyami/agentes_tropi_saas`, rama `main`.
- Supabase: `klunder-ai-business`, proyecto `lldxwtocjgqyhvwaozji`.
- URL: `https://lldxwtocjgqyhvwaozji.supabase.co`.
- La clave requerida es la clave **publishable** del proyecto, no `service_role`.
- No vincular a la base de datos original de Tropicaña.

## Ejecutar en PowerShell

Situarse en la carpeta local limpia del repositorio y ejecutar:

```powershell
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Falló git pull" }

npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw "Falló npm ci" }

$env:NEXT_PUBLIC_SUPABASE_URL = "https://lldxwtocjgqyhvwaozji.supabase.co"
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY = Read-Host "Pega la publishable key de klunder-ai-business"

npm run typecheck
if ($LASTEXITCODE -ne 0) { throw "Falló TypeScript" }

npm audit --audit-level=high
if ($LASTEXITCODE -ne 0) { throw "Falló npm audit" }

npm run build
if ($LASTEXITCODE -ne 0) { throw "Falló la compilación" }

git status --short
```

El proyecto Supabase no tiene usuarios creados. Las pruebas funcionales del navegador requieren registrar cuentas de prueba y ajustar **Authentication > URL Configuration** para permitir `http://localhost:3000/auth/callback`.

Iniciar `npm run dev` y verificar:
1. Crear usuario, confirmar correo si Auth así lo exige e iniciar sesión.
2. Crear una empresa desde `/workspace` y verificar asignación del rol propietario.
3. Mostrar catálogo de 35 agentes (10 incluidos/25 premium), todos como beta y sin ejecución real.
4. Editar el perfil empresarial como propietario o administrador.
5. Registrar otra cuenta existente y agregarla como colaborador; validar que no pueda editar el perfil.
6. Validar un segundo espacio/usuario y comprobar que la URL `?org=<UUID de otra empresa>` no permita entrar.
7. Verificar alta, cambio de rol y eliminación de miembros bajo permisos de propietario.

No ejecutar las migraciones `supabase/reference/fresh_schema_only/`: pertenecen a una arquitectura distinta.

## Verificaciones ya completadas en Supabase
- Se probó con `BEGIN ... ROLLBACK` el aprovisionamiento inicial, 10 permisos, FK entre consumo y ejecución, RLS de dos tenants y edición por roles.
- Se probó la RPC de membresías, detectando y corrigiendo un problema de tipos.
- Los tests transaccionales no dejaron organizaciones ni usuarios permanentes.
- Consejeros Supabase: **0 issues de rendimiento**, **0 de salud**, **9 advertencias de seguridad** correspondientes a funciones `SECURITY DEFINER` intencionalmente ejecutables por usuarios autenticados. Estas funciones contienen verificaciones de identidad/rol, pero requieren auditoría final antes de producción.

## Limitaciones
- GitHub Actions está bloqueado por el aviso de facturación informado previamente.
- El compilado Next.js del código nuevo y las pruebas end-to-end de navegador no están confirmados hasta ejecutar las validaciones locales.
- No hay motor de agentes, facturación activa, conectores ni cron reales en Fase 1.
- No se realizó despliegue Vercel.
