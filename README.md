# linux-vm-install

VM Linux gratuite pour **NEXUS Studio**, hébergée dans un **GitHub Codespace** (sans carte bancaire).

## Contenu

| Dossier / fichier | Rôle |
|---|---|
| `sandbox/` | Kit NEXUS d'origine (serveur de commandes + Docker) |
| `.devcontainer/devcontainer.json` | Dit à Codespaces d'installer Docker et d'ouvrir le port 8080 |
| `.devcontainer/post-start.sh` | À chaque démarrage : lance le kit et remet le port 8080 en Public |
| `extras/wake-vm.js` | Code serveur pour que NEXUS rallume le Codespace via l'API GitHub |

## Mise en route

1. Sur GitHub : **Code > Codespaces > Create codespace on main**. Au premier lancement, le kit se construit (plusieurs minutes).
2. Récupère le jeton de la VM dans le terminal du Codespace :
   ```bash
   cat sandbox/.env
   ```
   La valeur de `SANDBOX_TOKEN` va dans **NEXUS > Settings > Secrets**. Ne la publie jamais.
3. Ouvre l'onglet **Ports** du Codespace. Le port 8080 doit être **Public**. Copie son adresse (`https://nom-8080.app.github.dev`) dans `SANDBOX_URL`.
4. Dans NEXUS, onglet **Ordinateur Linux**, touche **Tester**.

## Remise en Public automatique du port (optionnel)

Ajoute un secret Codespaces nommé `GH_PAT` : GitHub > Settings > Codespaces > Secrets, avec un jeton GitHub qui a la permission `codespace`. Sans lui, remets le port en Public à la main après chaque réveil.

## Réveil automatique depuis NEXUS (optionnel)

Voir `extras/wake-vm.js`. Il exige des secrets `GH_CODESPACE_TOKEN` et `CODESPACE_NAME` côté serveur NEXUS.

## Dépannage

- `/tmp/nexus.log` : journal du démarrage du kit.
- `/tmp/post-start.log` : journal du script de démarrage.
