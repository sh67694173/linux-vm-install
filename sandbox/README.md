# NEXUS Studio — Kit Ordinateur Linux Virtuel (0 € / Sans GPU)

Ce dossier contient tout ce qu'il faut pour donner à ton agent **NEXUS Studio** un vrai ordinateur Linux isolé (Node 22, Python 3.12, Git, SQLite, Playwright/Chromium), **sans GPU** et **0 €/mois**.

## Option A — Oracle Cloud Always Free (24h/24 dans le cloud, 0 €)
1. Crée un compte Oracle Cloud Free Tier et déploie une instance **Ubuntu 24.04 ARM (VM.Standard.A1.Flex — jusqu'à 4 vCPU, 24 Go RAM)**.
2. Connecte-toi en SSH et installe Docker + Cloudflare Tunnel :
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER
   # Installe cloudflared pour un tunnel HTTPS gratuit sans ouvrir de port
   curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb -o cloudflared.deb
   sudo dpkg -i cloudflared.deb
   ```
3. Copie ce dossier `sandbox/` sur le serveur et lance :
   ```bash
   chmod +x start.sh && ./start.sh
   ```

## Option B — Ton propre PC (0 €, sans carte bancaire)
1. Installe **Docker Desktop** (avec WSL2 sous Windows) ou Docker Engine (Linux).
2. Ouvre un terminal dans `sandbox/` et lance :
   ```bash
   bash start.sh
   ```

## Connecter la VM à NEXUS Studio (HTTPS gratuit)
1. Lance le tunnel Cloudflare :
   ```bash
   cloudflared tunnel --url http://127.0.0.1:8080
   ```
2. Copie l'URL `https://xxxx.trycloudflare.com` affichée.
3. Dans **Settings > Secrets** de NEXUS Studio, ajoute :
   - `SANDBOX_URL` = l'URL HTTPS du tunnel
   - `SANDBOX_TOKEN` = le token généré dans `sandbox/.env`
4. Ouvre l'onglet **Ordinateur Linux** dans NEXUS Studio : le statut passe immédiatement au vert (**Connecté**).

## Sécurité intégrée
- Le conteneur tourne en utilisateur non-root (`nexus`), capacités Linux retirées (`cap_drop: ALL`), `no-new-privileges:true`.
- Le port `8080` est lié uniquement à `127.0.0.1` (seul Cloudflare Tunnel y accède).
- Toutes les routes d'exécution et de fichiers vérifient le `SANDBOX_TOKEN` en temps constant.
- Le jeton `SANDBOX_TOKEN` est effacé de l'environnement des commandes exécutées par l'agent.
- L'accès fichiers est strictement confiné à `/workspace`.
