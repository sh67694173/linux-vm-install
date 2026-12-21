#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker n'est pas installé. Installe Docker Engine (Linux) ou Docker Desktop (Windows/macOS)."
  exit 1
fi

if [ ! -f .env ]; then
  if command -v openssl >/dev/null 2>&1; then
    TOKEN="$(openssl rand -hex 32)"
  else
    TOKEN="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  fi
  cat > .env <<EOF
SANDBOX_TOKEN=${TOKEN}
WITH_DESKTOP=false
EOF
  echo "Fichier .env généré avec un SANDBOX_TOKEN sécurisé."
fi

echo "Construction et démarrage de la VM Linux CPU-Only NEXUS..."
docker compose up -d --build

echo ""
echo "VM démarrée en local sur http://127.0.0.1:8080"
echo "Test santé : curl http://127.0.0.1:8080/health"
echo ""
echo "Pour l'exposer gratuitement en HTTPS vers NEXUS Studio :"
echo "  cloudflared tunnel --url http://127.0.0.1:8080"
echo ""
echo "Ajoute ensuite dans les Secrets de NEXUS Studio :"
echo "  SANDBOX_URL   = https://xxxx.trycloudflare.com"
echo "  SANDBOX_TOKEN = (valeur de sandbox/.env)"
