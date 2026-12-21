// Réveil automatique du Codespace qui sert de VM à NEXUS Studio.
// À exécuter CÔTÉ SERVEUR uniquement : le jeton GitHub ne doit jamais aller dans le navigateur.
//
// Secrets serveur requis :
//   GH_CODESPACE_TOKEN  jeton GitHub avec la permission "codespace"
//   CODESPACE_NAME      nom du Codespace, ex. "fluffy-zebra-gxwvw6wg7g7529g7"
// Optionnel :
//   SANDBOX_URL         sinon construit à partir du nom : https://<nom>-8080.app.github.dev
//
// Trois façons de s'en servir :
//   vmStatus()        -> état du Codespace et de la VM, sans rien changer
//   wakeVm()          -> démarre le Codespace s'il est éteint et rend la main tout de suite
//   ensureVmAwake()   -> démarre si besoin, puis attend que la VM réponde (jusqu'à 3 minutes)

const API = "https://api.github.com";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function missingSecrets() {
  if (!process.env.GH_CODESPACE_TOKEN || !process.env.CODESPACE_NAME) {
    return { ok: false, error: "GH_CODESPACE_TOKEN ou CODESPACE_NAME manquant dans les Secrets" };
  }
  return null;
}

function gh(path, method = "GET") {
  return fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GH_CODESPACE_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(15000),
  });
}

function sandboxUrl() {
  const url = process.env.SANDBOX_URL || `https://${process.env.CODESPACE_NAME}-8080.app.github.dev`;
  return url.replace(/\/+$/, "");
}

// La VM répond-elle ? Un port encore privé renvoie une page de connexion GitHub, pas du JSON.
async function probeHealth() {
  try {
    const res = await fetch(sandboxUrl() + "/health", {
      signal: AbortSignal.timeout(6000),
      redirect: "manual",
    });
    if (!res.ok) return { healthy: false, hint: `La VM a répondu ${res.status} (port privé ou kit arrêté ?)` };
    const body = await res.json();
    return body && body.status === "ok" ? { healthy: true } : { healthy: false, hint: "Réponse inattendue" };
  } catch {
    return { healthy: false, hint: "La VM ne répond pas encore" };
  }
}

export async function vmStatus() {
  const missing = missingSecrets();
  if (missing) return missing;

  const res = await gh(`/user/codespaces/${encodeURIComponent(process.env.CODESPACE_NAME)}`);
  if (!res.ok) return { ok: false, error: `GitHub a répondu ${res.status}` };

  const state = (await res.json()).state; // Available, Shutdown, Starting, ShuttingDown...
  if (state !== "Available") return { ok: true, state, healthy: false };

  const probe = await probeHealth();
  return { ok: true, state, ...probe };
}

export async function wakeVm() {
  const status = await vmStatus();
  if (!status.ok || status.healthy) return status; // erreur, ou déjà réveillée

  if (status.state === "Shutdown" || status.state === "Archived") {
    const res = await gh(`/user/codespaces/${encodeURIComponent(process.env.CODESPACE_NAME)}/start`, "POST");
    if (!res.ok) return { ok: false, error: `Démarrage refusé par GitHub (${res.status})` };
    return { ok: true, state: "Starting", healthy: false };
  }
  // Déjà en train de démarrer, ou en train de s'éteindre : on ne relance pas, on réessaiera.
  return status;
}

// Évite de lancer plusieurs réveils en même temps si l'agent fait plusieurs demandes.
let waking = null;

export function ensureVmAwake({ timeoutMs = 180000, pollMs = 5000 } = {}) {
  if (waking) return waking;
  waking = (async () => {
    try {
      let status = await wakeVm();
      const end = Date.now() + timeoutMs;
      while (status.ok && !status.healthy && Date.now() < end) {
        await sleep(pollMs);
        status = status.state === "ShuttingDown" ? await wakeVm() : await vmStatus();
      }
      if (status.ok && !status.healthy) {
        return { ...status, ok: false, error: "La VM n'est pas prête dans le délai prévu, réessaie" };
      }
      return status;
    } finally {
      waking = null;
    }
  })();
  return waking;
}

// Routes pour un serveur Express. Le navigateur n'appelle que ces deux routes, jamais GitHub.
export function registerVmRoutes(app) {
  app.get("/api/vm-status", async (_req, res) => {
    try {
      res.json(await vmStatus());
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e) });
    }
  });

  // Rend la main tout de suite. Le navigateur appelle ensuite /api/vm-status toutes les 5 s.
  app.post("/api/wake-vm", async (_req, res) => {
    try {
      res.json(await wakeVm());
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e) });
    }
  });
}
