#!/usr/bin/env bash
# Lancé à chaque démarrage du Codespace (premier lancement ou réveil).
# 1) démarre le kit NEXUS dans Docker
# 2) remet le port 8080 en Public
# 3) lance le gardien qui éteint le Codespace quand il est inutilisé (économie d'heures)
cd "$(dirname "$0")/.."

# Attendre que Docker soit prêt (max ~2 min)
for _ in $(seq 1 60); do
  docker info >/dev/null 2>&1 && break
  sleep 2
done

echo "[post-start] démarrage du kit NEXUS..."
bash sandbox/start.sh > /tmp/nexus.log 2>&1 &

# Gardien d'arrêt automatique (désactivable : créer /tmp/keep-awake)
bash .devcontainer/idle-watchdog.sh >> /tmp/watchdog.log 2>&1 &

# Port public : avec le secret Codespaces GH_PAT s'il existe, sinon avec le jeton par défaut.
if [ -n "${CODESPACE_NAME:-}" ]; then
  for _ in $(seq 1 30); do
    if GH_TOKEN="${GH_PAT:-${GITHUB_TOKEN:-}}" gh codespace ports visibility 8080:public -c "$CODESPACE_NAME"; then
      echo "[post-start] port 8080 public"
      break
    fi
    sleep 10
  done
else
  echo "[post-start] CODESPACE_NAME absent : mets le port 8080 en Public à la main (onglet Ports)."
fi

wait
