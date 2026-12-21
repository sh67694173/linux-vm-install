// Réveille le Codespace GitHub qui sert de VM à NEXUS.
// À exécuter côté serveur uniquement : le jeton ne doit jamais aller dans le navigateur.
// Secrets requis : GH_CODESPACE_TOKEN (jeton GitHub avec la permission "codespace")
//                  CODESPACE_NAME (le nom du Codespace, ex. "fluffy-space-abc123")

const API = "https://api.github.com";

function gh(path, method = "GET") {
  return fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GH_CODESPACE_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function wakeVm() {
  const name = process.env.CODESPACE_NAME;
  if (!process.env.GH_CODESPACE_TOKEN || !name) {
    return { ok: false, error: "GH_CODESPACE_TOKEN ou CODESPACE_NAME manquant dans Secrets" };
  }

  // 1. Quel est l'état actuel de la machine ?
  let res = await gh(`/user/codespaces/${name}`);
  if (!res.ok) return { ok: false, error: `GitHub a répondu ${res.status}` };
  let state = (await res.json()).state;

  // 2. Si elle est éteinte, on la démarre.
  if (state === "Shutdown") {
    res = await gh(`/user/codespaces/${name}/start`, "POST");
    if (!res.ok) return { ok: false, error: `Démarrage refusé (${res.status})` };
    state = (await res.json()).state;
  }

  // 3. On attend jusqu'à 2 minutes qu'elle soit prête.
  for (let i = 0; i < 24 && state !== "Available"; i++) {
    await sleep(5000);
    res = await gh(`/user/codespaces/${name}`);
    if (res.ok) state = (await res.json()).state;
  }

  return state === "Available"
    ? { ok: true, state }
    : { ok: false, state, error: "Toujours pas prête, réessaie dans une minute" };
}

// Exemple de route pour un serveur Express :
export function registerWakeRoute(app) {
  app.post("/api/wake-vm", async (_req, res) => {
    try {
      res.json(await wakeVm());
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e) });
    }
  });
}
