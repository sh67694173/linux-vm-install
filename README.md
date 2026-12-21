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

- `GET /api/vm-status` : état du Codespace et de la VM.
- `POST /api/wake-vm` : démarre le Codespace et rend la main tout de suite ; le navigateur interroge ensuite `/api/vm-status` toutes les 5 secondes.
- `ensureVmAwake()` : pour le serveur, avant une commande de l'agent : réveille si besoin et attend jusqu'à 3 minutes.

Ce qui est gardé à l'arrêt : les fichiers du dossier `/workspace` de la VM, le jeton et l'adresse. Ce qui est perdu : les programmes en cours (serveurs de test, navigateur).

## Hébergement Oracle Cloud Always Free (toujours allumé, adresse stable)

Voir `oracle/cloud-init.yaml` : script à coller dans *Create instance > Advanced options > Management > Cloud-init script*. Il installe Docker et le kit, ouvre les ports 80 et 443, donne une adresse HTTPS gratuite (`https://<ip-avec-tirets>.sslip.io`) et met le kit à jour toutes les 15 minutes depuis ce dépôt (`AUTO_UPDATE`).

Avant de le coller, remplace `METS_TON_JETON_ICI` par ton jeton (32 caractères minimum, lettres et chiffres). Le même jeton va dans NEXUS > Settings > Secrets > `SANDBOX_TOKEN`. Le script refuse un jeton invalide avant d'installer quoi que ce soit.

Dans la console Oracle, ajoute aussi une règle d'entrée (Security List du sous-réseau) : source `0.0.0.0/0`, TCP, ports `80,443`. Journal d'installation sur la machine : `/var/log/nexus-install.log`.

Sur Oracle, `.devcontainer/` et `extras/wake-vm.js` ne servent pas : la machine ne s'éteint pas.

## Économiser les heures gratuites (arrêt automatique)

*(Codespaces seulement.)*

Un Codespace 2 cœurs consomme 2 heures de quota par heure réelle : le quota de 120 h donne donc environ **60 h par mois**.

`.devcontainer/idle-watchdog.sh` éteint le Codespace tout seul :

- Chaque minute, il lit `idleSeconds` dans `/health` : le temps écoulé depuis la dernière demande de NEXUS.
- Après **10 minutes** sans demande (`IDLE_MINUTES`), il arrête le Codespace.
- Il ne l'arrête **pas** si un travail tourne dans la VM (processeur du conteneur à 15 % ou plus).
- Il ne l'arrête **pas** si le fichier `/tmp/keep-awake` existe. Crée-le (`touch /tmp/keep-awake`) quand tu travailles à la main dans le Codespace, et supprime-le ensuite.
- Si le kit est injoignable pendant 30 minutes, il arrête aussi le Codespace.

Journal : `/tmp/watchdog.log`.

Filet de sécurité en plus : GitHub > Settings > Codespaces > **Default idle timeout**, mets 10 minutes.

## Dépannage

- `/tmp/nexus.log` : journal du démarrage du kit.
- `/tmp/post-start.log` : journal du script de démarrage.
- `/tmp/watchdog.log` : journal de l'arrêt automatique.
