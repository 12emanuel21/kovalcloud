# KobePOS — Contexto completo del proyecto (para continuar el desarrollo)

> **Para el asistente que recibe este documento:** tu rol es ayudar al dueño del proyecto a **redactar prompts
> (instrucciones) para Claude Code**, el agente que programa directamente en el servidor (VPS) donde vive el
> código y corre producción. Claude Code ya conoce el repositorio y puede leer el código, ejecutar pruebas y hacer
> commits; tú no necesitas escribir código, sino pedir con claridad **qué** se quiere, **por qué** y con qué
> **restricciones**. Responde siempre en español. Actualizado: **16 de diciembre de 2026**.

---

## 1. Qué es KobePOS

**KobePOS** (antes "KovalCloud"; el nombre interno de carpetas, contenedores y variables sigue siendo `koval`)
es un **SaaS multi-tenant para restaurantes** en Colombia (foco inicial: **Barranquilla**). Dominio comercial:
**https://kobepos.com** (landing pública). Cada restaurante tiene su carta en `kobepos.com/menu/<slug>` (y
soporte para subdominio `<slug>.kobepos.com`).

**Propuesta de valor:** "Controla, gestiona y vende mejor todos los días, sin dejar escapar ni un solo pedido."
Dos canales, un solo control:

1. **Salón:** menú con **código QR por mesa**; el pedido llega directo a cocina.
2. **WhatsApp 24/7:** un bot con IA (Gemini) atiende, toma pedidos, cobra domicilio y confirma pagos.

Y por detrás: **filtro de caja** (la caja aprueba pagos antes de que el pedido pase a cocina), **KDS / monitor de
cocina** en tiempo real, **despacho a repartidores** con aviso por WhatsApp, **encuesta de satisfacción** 1–5
estrellas, **stock diario**, **reservas con adelanto**, **ventas en vivo**, comandas térmicas y comprobante PDF.

### Planes comerciales (gating real en `backend_koval/src/plans/plan-features.ts`)
| Módulo | Plus | Pro |
|---|---|---|
| Menú QR por mesa, bot WhatsApp 24/7, caja/aprobación de pagos, domicilios, despacho a repartidores, Kanban/KDS | ✅ | ✅ |
| Promociones, comandas/tickets y comprobante PDF | ✅ | ✅ |
| Multisede, stock diario, reservas, encuesta de satisfacción, analítica de ventas | ❌ | ✅ |

También existe el nivel `CUSTOM` (parte de Pro con módulos activados/desactivados a mano por el SuperAdmin).
Los locales existentes están en PRO.

### Lenguaje del producto (obligatorio)
- Marca: **KobePOS**. No renombrar carpetas, contenedores, variables de entorno ni URLs internas que digan `koval`.
- **Nunca** escribir "Factura Electrónica". Usar **"Imprimir Comanda / Ticket"** y **"Descargar Comprobante PDF"**.

---

## 2. Arquitectura y stack

Monorepo en `/root/dev/kovalcloud` (GitHub privado del dueño, rama `main`):

| Carpeta | Tecnología | Función |
|---|---|---|
| `backend_koval/` | NestJS 11, Prisma 5.22, PostgreSQL 15, Redis 7 (BullMQ), Socket.IO, Gemini | API REST, bot/IA, pedidos, pagos, WebSockets |
| `frontend_koval/` | Next.js **16** (App Router), React 19, Tailwind v4, lucide-react | Landing, dashboard del restaurante, KDS, carta pública, SuperAdmin |
| `whatsapp_service/` | Node 20 + Express + **Baileys** (WhatsApp Web por QR) | Una sesión de WhatsApp por restaurante |
| `nginx/nginx.prod.conf` | nginx | Puerta de entrada única |
| `docker-compose.prod.yml` | Docker Compose | Producción |

> Next.js 16 tiene cambios incompatibles con versiones anteriores: `frontend_koval/AGENTS.md` exige leer la
> documentación incluida en `node_modules/next/dist/docs/` antes de programar.

### Producción (VPS Hetzner)
```
Internet → Cloudflare (WAF/TLS) → cloudflared (túnel) → nginx:80 → { backend:4000 | frontend:3000 }
                                                                     backend ⇄ baileys:5000 (red interna)
```
- Solo nginx publica un puerto, y solo en `127.0.0.1:80`. `db`, `redis`, `backend`, `frontend`, `baileys` quedan en la red interna `koval_network`.
- nginx: `/api/` → backend (quita el prefijo `/api`), `/meta/` → webhook de Meta, `/socket.io/` → tiempo real,
  `/uploads/menu/` → fotos de platos (volumen), `/videos/` → videos de la landing (caché 1 día), `/` → Next.
- Servicios en `docker-compose.prod.yml`: **`db`, `redis`, `backend`, `baileys`, `frontend`, `nginx`, `cloudflared`**.
- Volúmenes: `postgres_data`, `redis_data`, `backend_uploads`, **`baileys_auth`** (sesiones de WhatsApp; sobrevive a reinicios).
- Secretos en `.env` (no versionado; ver `.env.example`): `POSTGRES_PASSWORD`, `JWT_SECRET`, `INTERNAL_API_KEY`,
  `GOOGLE_GENERATIVE_AI_API_KEY`, `FRONTEND_URL`, `CLOUDFLARE_TUNNEL_TOKEN`, más opcionales (`GEMINI_*`,
  `CORS_ORIGINS`, `LEADS_RATE_LIMIT`, `GEOCODING_ENABLED`) y `NEXT_PUBLIC_*` (se fijan al **compilar** el frontend).
- Dominio anterior aún permitido en CORS: `kovalcloude.autobotsdev.dev`.

### Despliegue: `./start.sh` (único punto de entrada, desde el 16-dic-2026)
En el VPS, dentro de `/root/dev/kovalcloud`:
```bash
./start.sh                  # menú interactivo (1–7)
./start.sh frontend         # solo frontend   (también: backend | whatsapp | nginx | all)
./start.sh status           # estado + chequeos HTTP + migraciones pendientes (solo lectura)
./start.sh logs backend     # logs en vivo (frontend|backend|whatsapp|nginx|db|redis|cloudflared)
```
- Reconstruye solo el servicio pedido (`--no-deps`) y luego valida con `curl`: `/robots.txt`, `/sitemap.xml`, video
  con rango `206`, `/api/` 200 y `baileys /status`. Si algo falla, muestra `ERROR` y las últimas 30 líneas de logs.
- Antes de compilar el frontend comprueba que existan `demo-rapida.mp4` y `demo-completa.mp4` (no están en git).
- nginx: `nginx -t` en un contenedor temporal antes de recrear; si falla, no toca el nginx activo.
- **No aplica migraciones**: solo avisa si hay pendientes. Aplicarlas sigue siendo manual y con permiso:
  `docker compose -f docker-compose.prod.yml exec backend npx prisma migrate deploy`.
- Nunca hace `down` ni `down -v` ni toca volúmenes.

En los prompts basta con pedir "despliega con `./start.sh backend`" (o el servicio que corresponda).

### Entorno de Claude Code (commit `6a265a1`, 16-dic-2026)
- **`CLAUDE.md`** (raíz, < 80 líneas): mapa de servicios y reglas innegociables (multi-tenant por `restaurantId`
  del JWT, nada de comandos Prisma destructivos, el bot no ofrece lo que no está activo, privacidad de datos).
  Claude Code lo carga en cada conversación: **no hace falta repetir esas reglas en cada prompt**.
- **Subagentes** en `.claude/agents/` (Claude Code delega en ellos para ahorrar contexto):
  - `frontend`: solo `frontend_koval/`; revisa móvil 375 px y escritorio, `tsc` y `build`.
  - `backend`: `backend_koval/` y `whatsapp_service/`; tests, migraciones (sin aplicarlas), contrato de API.
  - `supervisor`: **solo lectura**; revisa el diff, la seguridad y los contratos entre servicios, y da veredicto
    **APROBADO / BLOQUEADO** con correcciones Crítico / Alto / Medio.
  Se pueden pedir por nombre: "usa el subagente supervisor para revisar el diff antes del commit".
- **`.claude/settings.json`**: bloquea la lectura de videos, audios, sesiones de WhatsApp, logs y lockfiles.

---

## 3. Mapa del código

### Backend (`backend_koval/src/`)
`admin` (SuperAdmin: restaurantes, uso de IA, tickets) · `ai` (Gemini con modelos de respaldo y medidor de costos) ·
`auth` (JWT, roles, 2FA TOTP, "sudo mode", aislamiento por tenant, bloqueo de login) · `branches` (multisede) ·
`categories` · `menu-items` (fotos, stock diario) · `orders` (Kanban, KDS, despacho, domicilio, comprobantes PDF,
exportación Excel, métricas) · `orders.gateway` (Socket.IO por restaurante/sede/cocina) · `meta-whatsapp` (bot:
flujo de pedido, prompts, sesiones de chat, escalamiento a humano, respuestas rápidas) · `chats` (bandeja de
conversaciones, adjuntos, pausa del bot) · `customers` · `delivery-zones` (zonas, tarifa fija o por distancia,
geocodificación) · `drivers` (repartidores) · `feedback` (encuesta pública por token) · `payments` (webhook de
**Wompi** con verificación de firma; pagos por transferencia con comprobante) · `plans` (Plus/Pro/Custom) ·
`promotions` · `reservations` (mesas, reservas con platos por puesto y adelanto) · `restaurants` (ajustes, horarios,
importación de menú con IA, temas de carta) · `superadmin` (centro de mando, radar de fallas, planes) · `leads`
(formulario de la landing) · `support` (tickets) · `users` (empleados de cocina) · `health` (salud del sistema) ·
`whatsapp-gateway` (puente con Baileys).

Modelos Prisma: `User`, `Plan`, `Restaurant`, `MenuCategory`, `MenuItem`, `Order`, `OrderItem`, `DeliveryDriver`,
`AutoReply`, `ChatHistory`, `SupportTicket`, `Customer`, `DeliveryZone`, `Branch`, `RestaurantTable`,
`Reservation`, `AiUsageLog`, `Promotion`, `OrderFeedback`, `SystemHealthEvent`, `CommercialLead`.
Roles: `SUPERADMIN`, `OWNER`, `KITCHEN` (la cocina está denegada por defecto salvo endpoints marcados).

### Frontend (`frontend_koval/src/app/`)
- Público: `/` (landing comercial), `/menu/[slug]` (carta + carrito), `/menu/[slug]/reserve`, `/feedback/[token]`, `/ticket/[orderId]`, `/login`.
- Restaurante: `/dashboard` (resumen), `/dashboard/orders` (Kanban), `/dashboard/menu`, `/dashboard/chats`,
  `/dashboard/qr`, `/dashboard/reservations`, `/dashboard/settings`, `/dashboard/support`, `/dashboard/whatsapp` (QR de vinculación).
- Cocina: `/kitchen/[restaurantId]` (KDS).
- SuperAdmin: `/admin`, `/admin/restaurants`, `/admin/leads`, `/admin/tickets`, `/admin/ai-usage`.
- SEO: `robots.ts`, `sitemap.ts`, `opengraph-image.tsx`, JSON-LD (Organization + SoftwareApplication), favicon/íconos KobePOS.

### WhatsApp (`whatsapp_service/src/`)
`whatsapp.ts` (sesiones), `connectionPolicy.ts` (reintentos), `waVersion.ts` (versión de WhatsApp Web en vivo),
`sessionHealth.ts` (reportes al Radar), `lidResolver.ts` (identificadores LID → número real), `nestjsBridge.ts`.
Todas sus rutas exigen `x-api-key` = `INTERNAL_API_KEY`. No está expuesto a Internet.

### Pruebas
- Backend: `npm test` (Jest) → **790 pruebas, 97 suites, todas en verde**.
- WhatsApp: `npm test` → **25 pruebas en verde** (Node 20 y 22).
- Frontend: `npx tsc --noEmit` y `npm run build`.
- ⚠️ En el backend **no usar `npm run lint`**: tiene `--fix` y reformatearía miles de líneas (el repo arrastra
  ~6.400 avisos de formato preexistentes). Se compara el lint contra HEAD, no se exige en cero.
- El VPS no tiene Node instalado: las pruebas se corren dentro de contenedores Docker.

---

## 4. Reglas permanentes (incluirlas o respetarlas en cada prompt)

1. **No** ejecutar `prisma migrate dev` contra producción. Solo crear el archivo SQL en `prisma/migrations/` y aplicarlo con `migrate deploy`.
2. **No** modificar datos de producción ni el `.env` de producción. Consultas de solo lectura sí, con cuidado.
3. **No** ejecutar comandos destructivos en producción. **No** hacer `git push` (el dueño hace push él mismo).
4. Mantener **todos los tests existentes** intactos y en verde; agregar pruebas para lo nuevo.
5. Mantener intactas las rutas funcionales: `/login`, `/dashboard`, `/admin`, `/menu/[slug]`, `/feedback/[token]`, `/kitchen`, `/ticket`.
6. **Nunca** commitear dumps de base de datos, `backup_db.sh`, `.env` ni `radiografia-codigo.md`.
7. Commits pequeños y separados por tema, con mensajes estilo `tipo(alcance): descripción` en español
   (`feat`, `fix`, `chore`, `refactor`). Commits con rutas explícitas, sin arrastrar archivos ajenos.
8. Antes de cambios de seguridad masivos: primero reporte de hallazgos clasificado (Crítico / Alto / Medio / OK), luego aprobación.
9. Lenguaje: "KobePOS", "Imprimir Comanda / Ticket", "Descargar Comprobante PDF". Nunca "Factura Electrónica".
10. Al terminar, Claude Code entrega: qué cambió, cómo se verificó (tests/build), y los **comandos exactos** de despliegue y validación.

---

## 5. Historial reciente (lo ya construido; no pedir de nuevo)

| Fecha | Commit | Qué se hizo |
|---|---|---|
| 2026-12-08 | `68801e0` | **Seguridad:** cabeceras (nosniff, X-Frame-Options SAMEORIGIN, Referrer-Policy) en Next y API, sin `X-Powered-By`; login con tiempo de respuesta igual exista o no el correo; bloqueo de cuenta 15 min tras 10 fallos (contraseña o 2FA); nginx pasa la IP real (anti-spoofing de `X-Forwarded-For`); eliminado `seed_admin.js` (tenía contraseñas en el código). |
| 2026-12-11 | `5b45112` | **Bot:** si la IA pierde el carrito (items vacío) al dar por listo un domicilio o recoger, el backend recupera el último carrito del chat (`cart-memory.ts`, en memoria, 3 h) y el resumen sale con los productos; sin productos pregunta cuáles en vez de prometer un resumen. |
| 2026-12-11 | `7c5bc5d` | **Bot:** el borrador cubre también nombre, dirección, barrio, sede y pago (`order-draft.ts`, reemplaza a `cart-memory.ts`): la IA cerró un domicilio sin dirección y el resumen no salía. Pedido listo pero incompleto → pregunta lo que falta. |
| 2026-12-11 | `62545b3` | **Bot:** un "sí" a secas tras "¿Confirmas?" registra el pedido aunque la IA no lo marque; el borrador guarda también el tipo de pedido; nunca se envía "pedido registrado" sin pedido (pregunta lo que falta); carta sin bebidas → el prompt prohíbe preguntarlas o inventar marcas. |
| 2026-12-11 | `9f97d14` | **Bot:** la red de seguridad respeta una respuesta de la IA que pregunta algo (p. ej. una recomendación); el carrito del pedido ya registrado no revive; prompt: una recomendación no es un pedido. |
| 2026-12-11 | `f5f43a3` | **IA:** respaldos de Gemini `gemini-3.5-flash` → `gemini-3.5-flash-lite` (los anteriores 2.5-flash-lite y 2.0-flash ya no existen para la cuenta); un modelo retirado (404) se salta. Principal sigue `gemini-2.5-flash`. **Desplegado 16-dic.** |
| 2026-12-11 | `40531ca` | **Bot:** la confirmación se ancla al último resumen: al aceptar se registra lo que el resumen mostró (pedido o adición); sin resumen pendiente no se registra nada (un "gracias" había duplicado el pedido como #03). **Desplegado 16-dic.** |
| 2026-12-16 | `8c31780` | **Bot:** sin bebidas disponibles hoy (ninguna, inactivas o agotadas), el prompt prohíbe mencionarlas y quita todos los ejemplos con bebidas; la detección usa solo categoría y nombre (no descripciones). Con bebidas, solo nombra las del INVENTARIO. **Desplegado 16-dic.** |
| 2026-12-16 | `1017392` | **Chats en vivo:** evento `whatsapp:incoming_message` (solo sala `restaurant_<id>`, nunca cocina). Panel: badge de no leídos en Chats y por conversación, "(N)" en el título, toast agrupado por contacto, sonido propio (silenciable, `localStorage`) y notificación del navegador opt-in. **Desplegado 16-dic.** |
| 2026-12-16 | `6a265a1` | **Entorno de trabajo:** `CLAUDE.md`, subagentes `frontend` / `backend` / `supervisor` y `./start.sh` de despliegue con validación automática. Sin cambios de lógica de negocio. |
| 2026-12-08 | `cfccaf3` | Versionada la migración de Wompi `20261025095120_add_wompi_payments` (ya estaba aplicada en producción). |
| 2026-12-08 | `73ee6a0` | **Baileys:** versión de WhatsApp Web consultada en vivo (arregla la caída del 30-nov por error 405), tope de 5 reintentos sin vincular, sin sockets huérfanos ni respuestas duplicadas; `npm test` compatible con Node 22. |
| 2026-12-08 | `3438704` | Landing definitiva: hero, sección "Dos canales, un solo control" (6 capacidades), planes, misión/visión, reproductor de 2 demos (53 s y 1:46 min), SEO técnico para Search Console. |
| 2026-12-06 | `b0eae3d` | Landing comercial en kobepos.com, formulario de interesados (`POST /public/leads`) y bandeja `/admin/leads`. |
| 2026-11-29 | `b6f753d` | Centro de mando del SuperAdmin: radar de fallas, métricas globales, planes Plus/Pro. |
| 2026-11-29 | `00b4b67` | Reservas web con platos por puesto y adelanto; encuesta disparada por el repartidor. |
| 2026-11-29 | `dbd3191` | Rebrand a KobePOS, promociones gancho, tono animado del bot. |
| 2026-11-29 | `216b129`, `ad3c101` | Mesas, reservas en el bot, medidor de costos de IA; stock diario; comandas térmicas y PDF. |
| Nov 2026 | varios | Multisede, zonas y tarifas de domicilio, geocodificación, Kanban por jornada, numeración diaria (#01), comprobantes de pago, adjuntos en la bandeja, instrucciones personalizadas del bot, protocolo anti-tóxico, Wompi, endurecimientos de seguridad. |

El repositorio tiene 112 commits en total.

---

## 6. Estado de seguridad (auditoría del 8-dic-2026)

**Verificado OK:**
- **Aislamiento entre restaurantes:** `TenantGuard`, `assertTenantAccess`; los sub-recursos se validan con `{id, restaurantId}`; las salas de Socket.IO se validan con el JWT.
- **JWT:** secreto obligatorio, se verifica en cada request si el usuario sigue activo y si cambió su contraseña. Hay 2FA y "sudo mode".
- **Respuestas sin secretos:** nunca salen contraseñas, el secreto 2FA ni las llaves de Meta/Wompi.
- **Validación de entrada:** `ValidationPipe` con `whitelist: true`; los precios los calcula el servidor.
- **Subidas de archivos:** tipo real por "magic bytes" (jpg/png/webp), límites de tamaño, nombres UUID.
- **Rate limiting:**
  - login 5/min por IP más bloqueo por cuenta;
  - leads, pedidos públicos, reservas y encuestas también limitados.
- **Webhooks:**
  - Wompi: firma SHA-256 en tiempo constante, monto verificado, doble confirmación con la API, idempotente.
  - Meta: firma HMAC.
  - Baileys: `x-api-key` con `timingSafeEqual`.
- **Infraestructura:** puertos internos no expuestos; `server_tokens off`; CORS estricto en producción; `.env` fuera de git.

**Pendientes acordados para más adelante:**
- (6) El límite de 5 pedidos públicos por minuto por IP puede afectar a comensales que comparten el Wi‑Fi del restaurante → subir el límite o contarlo por IP + restaurante.
- (8) Las llaves de Wompi y Meta se guardan en texto plano en la base → cifrarlas.
- Opcionales: Content-Security-Policy, HSTS (puede activarse en Cloudflare).

**Tareas manuales del dueño (no de Claude Code):**
- Activar 2FA en la cuenta SuperAdmin.
- Rotar la contraseña que aparecía en el antiguo `seed_admin.js`. Sigue en el historial de git: si el repo llega a ser público, reescribir el historial.
- Cambiar la contraseña de la cuenta de Betania Express.

---

## 7. Estado actual de producción (16-dic-2026, 10:55 UTC)

- **Desplegado y verificado:**
  - **16-dic, 10:52 UTC:** `backend` y `frontend` reconstruidos hasta `8c31780`. Quedan en producción `f5f43a3`
    (respaldos de Gemini), `40531ca` (confirmación anclada al resumen), `1017392` (aviso de chats en vivo) y
    `8c31780` (sin bebidas no se mencionan). `./start.sh status` en verde: API 200, `robots.txt` y `sitemap.xml`
    200, video 206, `baileys /status` OK, `nginx -t` OK, **sin migraciones pendientes**.
  - `baileys` y `nginx` siguen con la versión del 8-dic (no cambiaron desde entonces).
  - Todo lo anterior hasta el commit `68801e0`: landing nueva, `robots.txt`, `sitemap.xml`, video con descarga por rangos (206) y cabeceras de seguridad en la web y la API.
  - Baileys reconectó la sesión vinculada sin pedir QR.
  - No hay migraciones pendientes.
- **WhatsApp:**
  - La única sesión vinculada (Restaurante Koval) recibió "Logged Out" el 9-dic a las 00:36 UTC (19:36 en Colombia, 8-dic). Hay que volver a escanear el QR desde Dashboard > WhatsApp.
  - Las carpetas vacías de otros restaurantes en el volumen son restos de desvinculaciones y no causan problemas.
- **El error 405 de Baileys YA ESTÁ RESUELTO** (commit `73ee6a0`, en producción).
  - No generes prompts para "arreglarlo" con `fetchLatestBaileysVersion` o `Browsers.ubuntu`: sería un retroceso.
  - `waVersion.ts` consulta la versión vigente de WhatsApp Web; si falla, usa el repositorio de Baileys y luego la versión incluida.
  - Ante un 405 reintenta hasta 5 veces.
  - Comprobado el 9-dic con la imagen de producción: el QR sale sin 405.
- **Wompi:** en producción, con 1 restaurante con la pasarela activada.
- **Siguientes pasos sugeridos (sin orden fijo):**
  - Search Console:
    - verificar el dominio con un registro TXT en Cloudflare;
    - enviar `https://kobepos.com/sitemap.xml`;
    - validar el JSON-LD con la prueba de resultados enriquecidos.
  - Regrabar los videos demo: todavía muestran el titular anterior de la landing.
  - Resolver los pendientes de seguridad (6) y (8).
  - Onboarding de los primeros clientes de pago.

---

## 8. Cómo pedirle trabajo a Claude Code (plantilla recomendada)

```markdown
Contexto: KobePOS (/root/dev/kovalcloud). [1–2 líneas de por qué se necesita esto]

### TAREA 1: [nombre]
- Qué debe pasar (comportamiento esperado, en lenguaje de negocio)
- Dónde (pantalla/endpoint/servicio, si se sabe)
- Criterios de aceptación verificables (ej. "a 375 px no se corta", "un OWNER no puede ver pedidos de otro local")

### TAREA 2: ...

### Entrega
- Pruebas: tests existentes en verde + pruebas nuevas para lo agregado; tsc y build.
- Commit(s) separados: `tipo(alcance): ...` (sin push).
- Comandos exactos para desplegar y validar en producción.

Reglas: no `prisma migrate dev` en producción, no tocar datos ni `.env` de producción, no comandos destructivos,
no push, mantener rutas y tests existentes. Si algo es ambiguo o riesgoso, primero reporta y pregunta.
```

Consejos:
- Una idea de negocio por tarea, con criterios de aceptación medibles.
- Si se pide una auditoría, pedir primero el **reporte** y aprobar después las correcciones.
- Indicar siempre si algo **debe** o **no debe** desplegarse hoy.
- Pegar errores o capturas tal cual (logs, mensajes del navegador) cuando se reporte un fallo.
