#!/usr/bin/env bash
# Gardien d'économie d'heures : éteint le Codespace quand la VM n'est plus utilisée.
#
# Il vérifie chaque minute /health (champ idleSeconds : temps écoulé depuis la dernière
# demande autorisée de NEXUS). Il N'ÉTEINT PAS tant que :
#   - un travail tourne dans la VM (processeur du conteneur > BUSY_CPU %),
#   - le fichier /tmp/keep-awake existe (pour travailler à la main sans coupure).
#
# Réglages (variables d'environnement) :
#   IDLE_MINUTES  minutes sans activité avant l'arrêt          (défaut 10)
#   DOWN_MINUTES  minutes avec le kit injoignable avant l'arrêt (défaut 30)
#   BUSY_CPU      seuil de processeur (%) qui compte comme "travail en cours" (défaut 15)
#   CHECK_SECONDS pause entre deux vérifications               (défaut 60)

IDLE_SECONDS=$(( ${IDLE_MINUTES:-10} * 60 ))
DOWN_LIMIT=$(( ${DOWN_MINUTES:-30} * 60 ))
BUSY_CPU="${BUSY_CPU:-15}"
CHECK="${CHECK_SECONDS:-60}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080/health}"

# Un seul gardien à la fois
exec 9>/tmp/nexus-watchdog.lock
flock -n 9 || exit 0

TOKEN="${GH_PAT:-${GITHUB_TOKEN:-}}"
down=0

echo "[watchdog] démarré : arrêt après ${IDLE_SECONDS}s d'inactivité"

while true; do
  sleep "$CHECK"

  if [ -e /tmp/keep-awake ]; then
    down=0
    continue
  fi

  body="$(curl -fsS --max-time 5 "$HEALTH_URL" 2>/dev/null || true)"
  idle="$(printf '%s' "$body" | grep -o '"idleSeconds":[0-9]*' | cut -d: -f2)"

  if [ -z "$idle" ]; then
    # Kit injoignable (démarrage en cours ou panne)
    down=$(( down + CHECK ))
    if [ "$down" -ge "$DOWN_LIMIT" ]; then
      echo "[watchdog] kit injoignable depuis ${down}s : arrêt du Codespace"
      GH_TOKEN="$TOKEN" gh codespace stop -c "$CODESPACE_NAME" && exit 0
      down=0
    fi
    continue
  fi
  down=0

  if [ "$idle" -lt "$IDLE_SECONDS" ]; then
    continue
  fi

  # Inactif côté demandes : y a-t-il quand même un travail en cours dans la VM ?
  cpu="$(docker stats --no-stream --format '{{.CPUPerc}}' nexus-linux-vm 2>/dev/null | tr -d '% ')"
  if [ -n "$cpu" ] && awk -v c="$cpu" -v t="$BUSY_CPU" 'BEGIN{exit !(c+0 >= t+0)}'; then
    echo "[watchdog] inactif ${idle}s mais processeur à ${cpu}% : je laisse tourner"
    continue
  fi

  echo "[watchdog] inactif depuis ${idle}s : arrêt du Codespace"
  GH_TOKEN="$TOKEN" gh codespace stop -c "$CODESPACE_NAME" && exit 0
  echo "[watchdog] échec de l'arrêt, nouvelle tentative dans ${CHECK}s"
done
