#!/usr/bin/env bash
set -euo pipefail

# Configuracoes (podem ser sobrescritas via variaveis de ambiente)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "${SCRIPT_DIR}/.." && pwd)}"
SERVICE_NAME="${SERVICE_NAME:-rastreio-bot}"
BRANCH="${BRANCH:-main}"
LOCK_FILE="${LOCK_FILE:-/tmp/rastreio-deploy.lock}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080}"
NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
NVM_NODE_BIN="${NVM_NODE_BIN:-}"
DATA_DIR="${DATA_DIR:-$HOME/data/rastreio}"
BACKUP_DIR="${BACKUP_DIR:-${DATA_DIR}/backups}"
DB_FILE="${DB_FILE:-${DATA_DIR}/dev.db}"

# Todo o corpo fica dentro de main() para forcar o Bash a ler o arquivo
# inteiro na memoria antes de executar: um `git reset --hard` que altere o
# proprio deploy.sh durante o deploy nao corrompe a execucao.
main() {
  if [ -n "$NVM_NODE_BIN" ]; then
    export PATH="${NVM_NODE_BIN}:$PATH"
  elif [ -s "${NVM_DIR}/nvm.sh" ]; then
    # Carrega o NVM automaticamente (sem hardcodar versao do Node)
    set +u
    # shellcheck source=/dev/null
    . "${NVM_DIR}/nvm.sh"
    set -u
  fi

  log() {
    echo "[deploy $(date '+%Y-%m-%d %H:%M:%S')] $*"
  }

  PREV_COMMIT=""
  TARGET_COMMIT=""
  ROLLBACK_NEEDED=0
  LOCK_CHANGED=0
  BACKUP_PATH=""

  # Trap no EXIT (e nao ERR): chamadas explicitas a `exit 1` (health check,
  # is-active) tambem passam pelo rollback.
  rollback() {
    local exit_code=$?
    if [ "$exit_code" -ne 0 ] && [ "$ROLLBACK_NEEDED" -eq 1 ]; then
      log "ERROR: Falha detectada (exit $exit_code). Iniciando rollback para $PREV_COMMIT..."
      set +e
      git reset --hard "$PREV_COMMIT"
      # Restaura o backup do SQLite: protege contra uma migration que ja
      # tenha sido aplicada enquanto o codigo volta para o commit anterior.
      if [ -n "$BACKUP_PATH" ] && [ -f "$BACKUP_PATH" ]; then
        # Remove residuos de journal/WAL criados pela versao que falhou,
        # pois manter junto do banco restaurado corrompe o SQLite.
        rm -f "${DB_FILE}-journal" "${DB_FILE}-wal" "${DB_FILE}-shm"
        cp "$BACKUP_PATH" "$DB_FILE"
        log "Banco SQLite restaurado a partir de $BACKUP_PATH."
      fi
      # Reinstala dependencias somente se package-lock.json mudou. Se npm ci
      # rodar, o postinstall ja compila o projeto (evita build duplo); caso
      # contrario, apenas recompila. Se a falha foi de rede, npm ci e pulado
      # e o rollback nao fica dependente do registry.
      if [ "$LOCK_CHANGED" -eq 1 ]; then
        npm ci --no-audit --no-fund
      else
        npm run build
      fi
      sudo -n systemctl restart "$SERVICE_NAME"
      log "Rollback concluido para $PREV_COMMIT."
    fi
    exit "$exit_code"
  }
  trap rollback EXIT

  # Impede dois deploys simultaneos
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    log "ERROR: Outro deploy ja esta em andamento (lock: $LOCK_FILE)."
    exit 1
  fi

  cd "$APP_DIR"

  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    log "ERROR: node ou npm nao encontrado no PATH ($PATH)."
    exit 1
  fi

  # Somente depois de flock e cd $APP_DIR: evita `fatal: not a git repository`
  # quando o script e executado a partir de outro diretorio.
  PREV_COMMIT="$(git rev-parse HEAD)"

  log "Iniciando deploy a partir de $PREV_COMMIT (branch: $BRANCH)..."

  git fetch origin "$BRANCH"
  TARGET_COMMIT="$(git rev-parse "origin/$BRANCH")"

  if [ "$PREV_COMMIT" = "$TARGET_COMMIT" ]; then
    log "Ja esta no commit mais recente ($TARGET_COMMIT). Nada a fazer."
    exit 0
  fi

  # Backup do SQLite antes de qualquer alteracao: usa sqlite3 .backup
  # (consistente mesmo com o servico em execucao) com fallback para cp.
  if [ -f "$DB_FILE" ]; then
    mkdir -p "$BACKUP_DIR"
    BACKUP_PATH="${BACKUP_DIR}/dev-$(date '+%Y%m%d-%H%M%S').db"
    if command -v sqlite3 >/dev/null 2>&1; then
      sqlite3 "$DB_FILE" ".backup '$BACKUP_PATH'"
      log "Backup consistente do banco salvo em $BACKUP_PATH (sqlite3 .backup)."
    else
      cp "$DB_FILE" "$BACKUP_PATH"
      log "Backup do banco salvo em $BACKUP_PATH (sqlite3 indisponivel; fallback cp)."
    fi
    # Mantem apenas os 5 backups mais recentes
    ls -1t "${BACKUP_DIR}"/dev-*.db 2>/dev/null | tail -n +6 | xargs -r rm -f
  fi

  ROLLBACK_NEEDED=1

  git reset --hard "$TARGET_COMMIT"

  # Instala dependencias somente se package-lock.json mudou (git diff --quiet
  # evita o SIGPIPE do `grep -q` sob pipefail)
  if ! git diff --quiet "$PREV_COMMIT" "$TARGET_COMMIT" -- package-lock.json; then
    LOCK_CHANGED=1
    log "package-lock.json alterado. Executando npm ci..."
    npm ci --no-audit --no-fund
  else
    log "package-lock.json inalterado. Pulando npm ci."
  fi

  # Valida o addon nativo better-sqlite3 ANTES de mexer no servico: ele e um
  # modulo em C++ e o `npm ci` acima precisa de um prebuild compativel com a
  # versao do Node em producao ou de ferramentas de build (python3, make, g++
  # do build-essential). Sem este check, o falha apareceria so no restart.
  log "Validando o modulo nativo better-sqlite3..."
  if ! node -e "require('better-sqlite3')" >/dev/null 2>&1; then
    log "ERROR: o addon nativo better-sqlite3 nao carregou (node $(node -v))."
    log "ERROR: Verifique se ha prebuild para esta versao do Node ou instale python3, make e g++ (build-essential) e rode o deploy novamente."
    exit 1
  fi

  log "Aplicando migrations do Prisma (se houver)..."
  npx prisma migrate deploy

  log "Gerando Prisma Client e compilando TypeScript..."
  npm run build

  log "Reiniciando servico $SERVICE_NAME..."
  sudo -n systemctl restart "$SERVICE_NAME"

  # Health check com ate 10 tentativas (1s de intervalo)
  log "Verificando health check em $HEALTH_URL..."
  HEALTH_OK=0
  for i in $(seq 1 10); do
    if curl -sf --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
      HEALTH_OK=1
      break
    fi
    log "Aguardando servidor subir ($i/10)..."
    sleep 1
  done

  if [ "$HEALTH_OK" -ne 1 ]; then
    log "ERROR: Health check falhou em $HEALTH_URL apos restart."
    exit 1
  fi

  if ! sudo -n systemctl is-active --quiet "$SERVICE_NAME"; then
    log "ERROR: Servico $SERVICE_NAME nao esta ativo."
    exit 1
  fi

  ROLLBACK_NEEDED=0
  log "Deploy concluido com sucesso! Commit ativo: $TARGET_COMMIT"
}

main "$@"
