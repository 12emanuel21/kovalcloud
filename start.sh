#!/usr/bin/env bash
# KobePOS · despliegue a PRODUCCIÓN (docker-compose.prod.yml) en un comando.
#
#   ./start.sh                  menú interactivo
#   ./start.sh frontend         reconstruye y redespliega solo frontend
#   ./start.sh backend          reconstruye y redespliega solo backend (API NestJS)
#   ./start.sh whatsapp         reconstruye y redespliega solo baileys
#   ./start.sh nginx            valida (nginx -t) y recrea nginx para tomar nginx.prod.conf
#   ./start.sh all              backend + whatsapp + frontend + nginx
#   ./start.sh status           estado de contenedores + chequeos HTTP (solo lectura)
#   ./start.sh logs <servicio>  logs en vivo (frontend|backend|whatsapp|nginx|db|redis|cloudflared)
#
# Seguridad: nunca ejecuta `down`, `down -v` ni toca volúmenes (postgres_data, redis_data,
# backend_uploads, baileys_auth). Cada servicio se reconstruye con --no-deps (no reinicia db/redis).
# No aplica migraciones: si detecta pendientes, solo avisa.
#
# Variables opcionales: SITE_HOST (Host para los chequeos, por defecto kobepos.com),
#                       ASSUME_YES=1 (no preguntar si faltan los videos).

set -euo pipefail

cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

COMPOSE_FILE="docker-compose.prod.yml"
COMPOSE=(docker compose -f "$COMPOSE_FILE")
BASE_URL="http://127.0.0.1"
SITE_HOST="${SITE_HOST:-kobepos.com}"
VIDEOS=(frontend_koval/public/videos/demo-rapida.mp4 frontend_koval/public/videos/demo-completa.mp4)

if [[ -t 1 ]]; then
  RED=$'\033[0;31m'; GREEN=$'\033[0;32m'; YELLOW=$'\033[1;33m'; CYAN=$'\033[0;36m'; BOLD=$'\033[1m'; NC=$'\033[0m'
else
  RED=''; GREEN=''; YELLOW=''; CYAN=''; BOLD=''; NC=''
fi

FAILED=0

info()  { printf '%s\n' "${CYAN}==>${NC} $*"; }
warn()  { printf '%s\n' "${YELLOW}AVISO:${NC} $*"; }
ok()    { printf '  %s %s\n' "${GREEN}OK${NC}" "$*"; }
fail()  { printf '  %s %s\n' "${RED}ERROR${NC}" "$*"; FAILED=1; }
die()   { printf '%s\n' "${RED}$*${NC}" >&2; exit 1; }

# Nombre en el compose a partir del alias que usa el usuario
svc_name() {
  case "${1:-}" in
    frontend|front) echo frontend ;;
    backend|api)    echo backend ;;
    whatsapp|baileys|wa) echo baileys ;;
    nginx)          echo nginx ;;
    db|postgres)    echo db ;;
    redis)          echo redis ;;
    cloudflared|tunnel) echo cloudflared ;;
    *) return 1 ;;
  esac
}

confirm() {
  local prompt="$1" answer=""
  [[ "${ASSUME_YES:-0}" == "1" ]] && return 0
  if [[ ! -r /dev/tty ]]; then
    warn "Sin terminal para confirmar; se cancela (usa ASSUME_YES=1 para forzar)."
    return 1
  fi
  read -r -p "$prompt [s/N] " answer </dev/tty || true
  [[ "$answer" =~ ^[sSyY]$ ]]
}

preflight() {
  command -v docker >/dev/null 2>&1 || die "Docker no está instalado o no está en el PATH."
  [[ -f "$COMPOSE_FILE" ]] || die "No se encuentra $COMPOSE_FILE."
  [[ -f .env ]] || die "Falta .env (ver .env.example)."
}

git_notice() {
  local changes
  changes="$(git status -s 2>/dev/null || true)"
  if [[ -n "$changes" ]]; then
    warn "hay archivos sin commit (se despliega lo que está en disco):"
    printf '%s\n' "$changes" | sed 's/^/    /'
  fi
}

check_videos() {
  local missing=() v
  for v in "${VIDEOS[@]}"; do [[ -f "$v" ]] || missing+=("$v"); done
  if (( ${#missing[@]} )); then
    printf '%s\n' "${RED}${BOLD}Faltan videos de la landing:${NC}"
    printf "${RED}    %s${NC}\n" "${missing[@]}"
    printf '%s\n' "${RED}La landing quedaría sin videos (no están en git; cópialos al servidor).${NC}"
    confirm "¿Continuar de todos modos?" || die "Despliegue de frontend cancelado."
  fi
}

# Avisa (sin aplicar) si hay migraciones del repo que no figuran como aplicadas en la base
check_migrations() {
  local applied repo pending
  applied="$("${COMPOSE[@]}" exec -T db psql -U koval_admin -d koval_db -Atc \
    "select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null" 2>/dev/null)" \
    || { warn "no se pudo consultar _prisma_migrations (¿db apagada?)."; return 0; }
  repo="$(find backend_koval/prisma/migrations -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort)"
  pending="$(comm -23 <(printf '%s\n' "$repo") <(printf '%s\n' "$applied" | sort))"
  if [[ -n "$pending" ]]; then
    warn "migraciones del repo NO aplicadas en producción:"
    printf '%s\n' "$pending" | sed 's/^/    /'
    printf '    %s\n' "Aplicar solo si corresponde: ${COMPOSE[*]} exec backend npx prisma migrate deploy"
  else
    ok "sin migraciones pendientes"
  fi
}

# ---------- chequeos ----------

container_running() {
  local svc="$1" id state i
  for i in $(seq 1 30); do
    id="$("${COMPOSE[@]}" ps -q "$svc" 2>/dev/null || true)"
    if [[ -n "$id" ]]; then
      state="$(docker inspect -f '{{.State.Status}} {{.State.Restarting}}' "$id" 2>/dev/null || true)"
      [[ "$state" == "running false" ]] && { ok "contenedor $svc en ejecución"; return 0; }
    fi
    sleep 2
  done
  fail "contenedor $svc no está en ejecución (estado: ${state:-inexistente})"
  return 1
}

# http_check <descripción> <ruta> <código esperado> [args extra de curl...]
http_check() {
  local desc="$1" path="$2" expected="$3" code="000" i
  shift 3
  for i in $(seq 1 20); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H "Host: $SITE_HOST" "$@" "$BASE_URL$path" || true)"
    [[ "$code" == "$expected" ]] && { ok "$desc ($path -> $code)"; return 0; }
    sleep 3
  done
  fail "$desc ($path -> $code, esperado $expected)"
  return 1
}

check_frontend() {
  local rc=0
  container_running frontend || rc=1
  http_check "robots.txt" /robots.txt 200 || rc=1
  http_check "sitemap.xml" /sitemap.xml 200 || rc=1
  http_check "video por rangos" /videos/demo-rapida.mp4 206 -r 0-1023 || rc=1
  return $rc
}

check_backend() {
  local rc=0
  container_running backend || rc=1
  http_check "API" /api/ 200 || rc=1
  return $rc
}

check_whatsapp() {
  local rc=0
  container_running baileys || rc=1
  # /status exige x-api-key: se consulta desde dentro del contenedor (la clave no sale de él)
  if "${COMPOSE[@]}" exec -T baileys sh -c \
      'wget -q -O /dev/null -T 10 --header="x-api-key: $INTERNAL_API_KEY" http://127.0.0.1:5000/status' >/dev/null 2>&1; then
    ok "baileys /status"
  else
    fail "baileys /status no responde"; rc=1
  fi
  return $rc
}

check_nginx() {
  local rc=0
  container_running nginx || rc=1
  if "${COMPOSE[@]}" exec -T nginx nginx -t >/dev/null 2>&1; then ok "nginx -t (contenedor activo)"; else fail "nginx -t"; rc=1; fi
  http_check "API vía nginx" /api/ 200 || rc=1
  http_check "robots.txt vía nginx" /robots.txt 200 || rc=1
  http_check "video por rangos vía nginx" /videos/demo-rapida.mp4 206 -r 0-1023 || rc=1
  return $rc
}

show_logs_on_fail() {
  local svc="$1"
  printf '%s\n' "${RED}--- últimas 30 líneas de logs: $svc ---${NC}"
  "${COMPOSE[@]}" logs --no-color --tail=30 "$svc" || true
  printf '%s\n' "${RED}--- fin logs $svc ---${NC}"
}

verify() {
  local svc="$1"
  info "Validando $svc"
  case "$svc" in
    frontend) check_frontend || show_logs_on_fail frontend ;;
    backend)  check_backend  || show_logs_on_fail backend ;;
    baileys)  check_whatsapp || show_logs_on_fail baileys ;;
    nginx)    check_nginx    || show_logs_on_fail nginx ;;
  esac
}

# ---------- despliegues ----------

deploy_service() {
  local svc="$1"
  [[ "$svc" == "frontend" ]] && check_videos
  info "Construyendo y desplegando $svc"
  "${COMPOSE[@]}" up -d --build --no-deps "$svc"
  [[ "$svc" == "backend" ]] && { info "Migraciones"; check_migrations; }
  verify "$svc"
}

deploy_nginx() {
  info "Validando nginx/nginx.prod.conf (contenedor temporal)"
  if ! "${COMPOSE[@]}" run --rm --no-deps -T nginx nginx -t; then
    die "nginx -t falló con la configuración nueva: NO se recrea nginx."
  fi
  info "Recreando nginx (--force-recreate para tomar el archivo montado)"
  "${COMPOSE[@]}" up -d --no-deps --force-recreate nginx
  verify nginx
}

deploy_all() {
  check_videos
  deploy_service backend
  deploy_service baileys
  ASSUME_YES=1 deploy_service frontend   # los videos ya se confirmaron arriba
  deploy_nginx
}

status() {
  info "Contenedores ($COMPOSE_FILE)"
  "${COMPOSE[@]}" ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}'
  info "Salud"
  check_backend  || true
  check_whatsapp || true
  check_frontend || true
  check_nginx    || true
  info "Migraciones"
  check_migrations
}

logs() {
  local svc
  svc="$(svc_name "${1:-}")" || die "Servicio desconocido: '${1:-}'. Usa: frontend|backend|whatsapp|nginx|db|redis|cloudflared"
  info "Logs en vivo de $svc (Ctrl+C para salir)"
  "${COMPOSE[@]}" logs -f --tail=100 "$svc" || true
}

finish() {
  echo
  if (( FAILED )); then
    printf '%s\n' "${RED}${BOLD}Terminado con errores (ver arriba).${NC}"
    exit 1
  fi
  printf '%s\n' "${GREEN}${BOLD}Todo OK.${NC}"
}

# ---------- menú ----------

logs_menu() {
  local choice
  cat <<EOF

${BOLD}Logs en vivo${NC}
  1) frontend   2) backend   3) whatsapp (baileys)   4) nginx
  5) db         6) redis     7) cloudflared          0) volver
EOF
  read -r -p "Opción: " choice </dev/tty || return 0
  case "$choice" in
    1) logs frontend ;; 2) logs backend ;; 3) logs whatsapp ;; 4) logs nginx ;;
    5) logs db ;; 6) logs redis ;; 7) logs cloudflared ;; *) return 0 ;;
  esac
}

menu() {
  local choice
  cat <<EOF
${BOLD}${CYAN}KobePOS · despliegue a producción${NC}
  1) Desplegar solo Frontend ($SITE_HOST)
  2) Desplegar solo Backend (API / NestJS)
  3) Desplegar solo WhatsApp (Baileys)
  4) Recargar Nginx (nginx -t + --force-recreate)
  5) Desplegar Todo (Frontend + Backend + WhatsApp + Nginx)
  6) Ver Estado y Salud
  7) Ver Logs en vivo
  0) Salir
EOF
  read -r -p "Opción: " choice </dev/tty || exit 0
  case "$choice" in
    1) git_notice; deploy_service frontend ;;
    2) git_notice; deploy_service backend ;;
    3) git_notice; deploy_service baileys ;;
    4) git_notice; deploy_nginx ;;
    5) git_notice; deploy_all ;;
    6) status ;;
    7) logs_menu; exit 0 ;;
    0|"") exit 0 ;;
    *) die "Opción inválida: $choice" ;;
  esac
  finish
}

usage() {
  sed -n '3,11p' "$0" | sed 's/^# \{0,1\}//'
}

main() {
  preflight
  case "${1:-}" in
    "")       menu ;;
    frontend) git_notice; deploy_service frontend; finish ;;
    backend)  git_notice; deploy_service backend; finish ;;
    whatsapp|baileys) git_notice; deploy_service baileys; finish ;;
    nginx)    git_notice; deploy_nginx; finish ;;
    all)      git_notice; deploy_all; finish ;;
    status)   status; finish ;;
    logs)     logs "${2:-}" ;;
    -h|--help|help) usage ;;
    *) usage; exit 1 ;;
  esac
}

main "$@"
