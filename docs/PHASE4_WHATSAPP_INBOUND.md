# Fase 4.6 — WhatsApp entrante (sin respuestas automáticas)

## Alcance implementado
- `GET /api/webhooks/whatsapp`: verificación del challenge de Meta (token privado).
- `POST /api/webhooks/whatsapp`: lee el cuerpo original hasta 1 MiB, valida `X-Hub-Signature-256` con `META_APP_SECRET`, analiza eventos y registra mensajes mediante una RPC exclusiva de servidor.
- La asociación empresa–número se realiza **solo** contra `workspace_integrations` de WhatsApp con estado `verified` y organización `active`.
- Supabase guarda conversaciones por organización y mensajes entrantes con clave de idempotencia (número receptor, ID de Meta). Las políticas RLS permiten leer únicamente a integrantes activos de la empresa o al superadministrador de la plataforma.
- El panel `/workspace` contiene una bandeja de solo lectura para los 15 mensajes entrantes más recientes; no se crea un tercer panel.
- Mensajes de texto: almacena el cuerpo (máximo 4096 caracteres). Otros tipos: solo metadatos, no archivos ni contenido multimedia. Los eventos de estado de entrega sin `messages` se reconocen, pero no se almacenan todavía.

## Variables privadas obligatorias
```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-id>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<secret-server-only>
INTEGRATION_ENCRYPTION_KEY=<64-hex-characters>
META_GRAPH_API_VERSION=<supported-vXX.Y>
META_APP_SECRET=<Meta-app-secret>
META_WEBHOOK_VERIFY_TOKEN=<random-shared-verification-token>
```
Nunca agregar estas credenciales a GitHub ni usar `NEXT_PUBLIC_` para secretos.

## Pasos para conectar Meta
1. Configurar las variables privadas en el entorno de ejecución de Next.js.
2. Guardar una integración WhatsApp con `phone_number_id`, `business_account_id` y token válido.
3. Utilizar **Verificar conexión** en el panel empresarial. Solo conexiones verificadas reciben mensajes.
4. Publicar el sitio en un dominio HTTPS y registrar en Meta la callback `https://<dominio>/api/webhooks/whatsapp`.
5. Introducir el mismo Verify Token en Meta y activar la suscripción `messages` del WhatsApp Business Account correspondiente.
6. Probar la verificación GET y un POST firmado real desde Meta, después comprobar la bandeja y los registros de Supabase. **No se han hecho estas pruebas de extremo a extremo.**

## Comportamiento seguro
- Firma ausente/inválida: HTTP 403, sin procesar mensajes.
- JSON malformado: HTTP 400.
- Número desconocido, empresa suspendida o error de base de datos: HTTP 503; no se confirma el lote para permitir reintentos.
- Se registra cada mensaje una sola vez; si un lote se reintenta tras un fallo parcial, los mensajes existentes se reconocen como duplicados.
- Meta puede entregar eventos múltiples por POST; el receptor acepta hasta 40 mensajes por solicitud.
- No se envían mensajes, campañas, respuestas automáticas ni se ejecutan agentes.
- Desconectar la integración elimina las credenciales locales; la revocación del token de Meta se hace por separado.
- La recepción todavía requiere pruebas de compilación, prueba de firma real y validación de límites. No tratar este código como producción lista.

## Validación de base de datos
Ejecutado contra `klunder-ai-business` el archivo `supabase/tests/phase4_whatsapp_ingestion.sql` en transacción revertida: primer mensaje `inserted`, segundo `duplicate`, otro número de empresa separada `inserted`, número no mapeado rechazado y permisos de escritura cliente denegados.
