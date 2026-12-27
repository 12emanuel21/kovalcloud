# KobePOS (repo kovalcloud) — reglas para Claude Code

SaaS multi-tenant de POS + bot de WhatsApp con IA para restaurantes. Producción en este mismo VPS
con `docker-compose.prod.yml` (proyecto Docker `kovalcloud`). Node NO está instalado en el host:
compilar y probar dentro de Docker.

## Mapa del monorepo

| Ruta | Stack | Servicio prod | Puerto interno |
|---|---|---|---|
| `frontend_koval/` | Next.js (App Router), React, Tailwind | `frontend` | 3000 |
| `backend_koval/` | NestJS, Prisma, PostgreSQL, Redis/BullMQ, Socket.IO, Gemini | `backend` (alias `koval_backend`) | 4000 |
| `whatsapp_service/` | Express + Baileys (QR, sesiones por restaurante) | `baileys` | 5000 |
| `nginx/nginx.prod.conf` | Gateway (montado como archivo) | `nginx` | 127.0.0.1:80 |
| — | Túnel Cloudflare -> `http://nginx:80` | `cloudflared` | — |
| — | `postgres:15` / `redis:7-alpine` | `db` / `redis` | 5432 / 6379 |

Rutas nginx: `/api/` -> backend (quita `/api`), `/meta/` -> webhook Meta, `/socket.io/` -> backend,
`/uploads/menu/` -> volumen `backend_uploads`, `/videos/` y `/` -> frontend.
Volúmenes con datos reales: `postgres_data`, `redis_data`, `backend_uploads`, `baileys_auth`.
`frontend_koval/CLAUDE.md` aplica dentro del frontend (Next.js con cambios incompatibles: leer sus docs).
`docker-compose.yml` / `docker-compose.dev.yml` son de desarrollo; producción es solo `docker-compose.prod.yml`.

## Reglas innegociables

1. **Multi-tenant estricto:** toda query, mutación, job o evento Socket.IO filtra por el
   `restaurantId` del JWT/sesión (o de la sala del socket autenticado), **jamás** del body,
   query string o payload del cliente.
2. **Base de datos de producción:** prohibido `prisma migrate dev`, `prisma migrate reset`,
   `prisma db push` (con o sin `--force-reset`) y `docker compose down -v`. Las migraciones se
   aplican solo con `docker compose -f docker-compose.prod.yml exec backend npx prisma migrate deploy`,
   y únicamente cuando el usuario lo pida.
3. **Bot:** nunca menciona, ofrece ni sugiere productos o categorías que el restaurante no tenga
   activos/disponibles hoy. Todo lo que el prompt lista sale de datos filtrados por disponibilidad.
4. **Privacidad:** nada de datos reales de restaurantes o personas (nombres, teléfonos, direcciones,
   pedidos) en capturas, seeds, fixtures, logs públicos ni commits. Usar datos ficticios.
5. **Secretos:** `.env` nunca se lee en voz alta ni se commitea; comparación de claves con
   `timingSafeEqual`.
6. No tocar producción (deploy, migraciones, reinicios) sin que el usuario lo pida en ese turno.
7. Nunca commitear `radiografia-codigo.md`, `CONTEXTO-KOBEPOS.md`, `backups/` ni videos `.mp4`.

## Delegación a subagentes (cuidar el contexto)

- Cambios en `frontend_koval/` -> subagente **`frontend`**.
- Cambios en `backend_koval/` o `whatsapp_service/` -> subagente **`backend`**.
- Auditoría de seguridad, revisión de diff, contratos entre servicios o chequeo pre-despliegue
  -> subagente **`supervisor`** (solo lectura; veredicto APROBADO / BLOQUEADO).
- Correr suites (tests, tsc, builds) o escribir tests de borde/regresión -> subagente **`qa`** (devuelve solo total, fallos y causa raíz).
- Un cambio que cruza servicios: `backend` primero (define el contrato), luego `frontend`, luego `supervisor`.
- Cada subagente devuelve **solo** un resumen corto: archivos tocados, pruebas ejecutadas,
  riesgos y servicio a redesplegar. Nada de volcar archivos completos al hilo principal.
- El hilo principal no lee archivos grandes que un subagente ya revisó; confía en su resumen.

## Verificación (sin Node en el host)

```bash
# Backend: tipos + tests unitarios
docker build -q --target dev -t kobepos-backend-dev ./backend_koval && \
  docker run --rm kobepos-backend-dev sh -c "npx tsc --noEmit -p tsconfig.json && npx jest"
# WhatsApp: tipos + tests (node --test)
docker build -q --target dev -t kobepos-wa-dev ./whatsapp_service && \
  docker run --rm kobepos-wa-dev npm test
# Frontend: tipos + build de producción
docker build -q --target dev -t kobepos-frontend-dev ./frontend_koval && \
  docker run --rm kobepos-frontend-dev npx tsc --noEmit
docker build --target build ./frontend_koval
```

## Despliegue

Único punto de entrada: **`./start.sh`** (menú) o `./start.sh frontend|backend|whatsapp|nginx|all|status|logs <svc>`.
Reconstruye solo el servicio indicado (`--no-deps`), valida con `curl` y muestra logs si falla.
Nunca hace `down`, ni toca volúmenes. Si avisa de migraciones pendientes, aplicarlas solo con
permiso explícito (regla 2).

**Backend con migraciones de Prisma (orden obligatorio, con permiso explícito):** `start.sh backend`
levanta el código nuevo antes de migrar y `exec backend ...` corre en el contenedor viejo (sin la
migración nueva), así que:

1. Backup manual de la base.
2. `docker compose -f docker-compose.prod.yml build backend`
3. `docker compose -f docker-compose.prod.yml run --rm --no-deps backend npx prisma migrate deploy`
   (imagen nueva; el backend viejo sigue atendiendo: las migraciones deben ser aditivas).
4. `./start.sh backend`

## Estilo

- Código y comentarios en español, como el resto del repo. Commits: `tipo(área): descripción`.
- Cambios mínimos y enfocados; no refactorizar lo que no se pidió.

## Modularidad

- Máximo ~250 líneas por archivo nuevo o tocado (tope duro 350). Si un cambio lo supera, dividir
  antes de seguir: página = composición; lógica en hooks `useX.ts`; UI en componentes de una sola
  responsabilidad; tipos y helpers en `lib/` o `types.ts` compartidos.
- Prohibido copiar helpers (`apiErrorMessage`, formatos de moneda/fecha, Modo Dios) o listas de
  roles y rutas: importar el existente.
- Los archivos que ya superan 350 líneas no crecen: cualquier cambio en ellos empieza extrayendo
  el bloque que se va a tocar.
