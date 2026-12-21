import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PORT = parseInt(process.env.PORT || '8080', 10);
const WORKSPACE_DIR = path.resolve(process.env.WORKSPACE_DIR || '/workspace');
const SANDBOX_TOKEN = process.env.SANDBOX_TOKEN || '';
const MAX_EXEC_TIMEOUT_MS = Math.min(
  120000,
  Math.max(1000, parseInt(process.env.MAX_EXEC_TIMEOUT_MS || '60000', 10))
);
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_OUTPUT_CHARS = 32000;
// Dernière requête autorisée (commande, fichier, navigateur). Sert au gardien
// .devcontainer/idle-watchdog.sh pour éteindre le Codespace quand la VM n'est plus utilisée.
let lastActivity = Date.now();

if (!SANDBOX_TOKEN) {
  console.error('[NEXUS Sandbox] FATAL: SANDBOX_TOKEN environment variable is required.');
  process.exit(1);
}

function constantTimeTokenMatch(provided, expected) {
  const a = Buffer.from(provided || '', 'utf8');
  const b = Buffer.from(expected || '', 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthorized(req) {
  const auth = req.headers['authorization'] || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  return constantTimeTokenMatch(match[1].trim(), SANDBOX_TOKEN);
}

function resolveSafePath(relativePath) {
  const cleaned = String(relativePath || '.').replace(/^\/+/, '');
  const resolved = path.resolve(WORKSPACE_DIR, cleaned);
  if (resolved !== WORKSPACE_DIR && !resolved.startsWith(WORKSPACE_DIR + path.sep)) {
    throw new Error('Path outside workspace is not allowed.');
  }
  return resolved;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('Payload too large.');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function truncateText(text, maxChars = MAX_OUTPUT_CHARS) {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + `\n... [truncated ${text.length - maxChars} chars]`;
}

function isSafeBrowserUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block link-local cloud metadata endpoints
    if (host === '169.254.169.254' || host === 'metadata.google.internal') return false;
    return true;
  } catch {
    return false;
  }
}

async function detectRuntimes() {
  const checks = [
    ['node', ['--version']],
    ['python3', ['--version']],
    ['git', ['--version']],
    ['pnpm', ['--version']],
  ];
  const runtimes = {};
  for (const [cmd, args] of checks) {
    try {
      const { stdout, stderr } = await execFileAsync(cmd, args, { timeout: 3000 });
      runtimes[cmd] = (stdout || stderr).trim().split('\n')[0];
    } catch {
      runtimes[cmd] = null;
    }
  }
  return runtimes;
}

async function walkWorkspace(dir, baseDir, depth = 0, acc = []) {
  if (depth > 4 || acc.length >= 250) return acc;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (['node_modules', '.git', '__pycache__', '.venv', 'dist'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full);
    if (entry.isDirectory()) {
      acc.push({ path: rel, type: 'dir', size: 0 });
      await walkWorkspace(full, baseDir, depth + 1, acc);
    } else if (entry.isFile()) {
      const stat = await fs.stat(full);
      acc.push({ path: rel, type: 'file', size: stat.size });
    }
    if (acc.length >= 250) break;
  }
  return acc;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const method = (req.method || 'GET').toUpperCase();

  try {
    // Public liveness probe (no secrets or command output exposed)
    if (method === 'GET' && url.pathname === '/health') {
      const memTotal = os.totalmem();
      const memFree = os.freemem();
      const runtimes = await detectRuntimes();
      return sendJson(res, 200, {
        status: 'ok',
        hostname: os.hostname(),
        platform: `${os.platform()} ${os.arch()}`,
        cpus: os.cpus().length,
        memoryTotalMb: Math.round(memTotal / (1024 * 1024)),
        memoryFreeMb: Math.round(memFree / (1024 * 1024)),
        uptimeSeconds: Math.round(os.uptime()),
        idleSeconds: Math.round((Date.now() - lastActivity) / 1000),
        workspace: WORKSPACE_DIR,
        runtimes,
      });
    }

    // All remaining endpoints require Bearer SANDBOX_TOKEN
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { error: 'Unauthorized: valid SANDBOX_TOKEN required.' });
    }
    lastActivity = Date.now();

    if (method === 'POST' && url.pathname === '/exec') {
      const body = await readJsonBody(req);
      const command = typeof body.command === 'string' ? body.command.trim() : '';
      if (!command) {
        return sendJson(res, 400, { error: 'Missing "command" string.' });
      }
      const cwd = body.cwd ? resolveSafePath(body.cwd) : WORKSPACE_DIR;
      const timeout = Math.min(
        MAX_EXEC_TIMEOUT_MS,
        Math.max(1000, Number(body.timeoutMs) || 30000)
      );

      const started = Date.now();
      try {
        const { stdout, stderr } = await execFileAsync('/bin/bash', ['-lc', command], {
          cwd,
          timeout,
          maxBuffer: 4 * 1024 * 1024,
          env: {
            ...process.env,
            SANDBOX_TOKEN: '', // Do not leak control token into executed commands
          },
        });
        return sendJson(res, 200, {
          ok: true,
          exitCode: 0,
          durationMs: Date.now() - started,
          stdout: truncateText(stdout || ''),
          stderr: truncateText(stderr || ''),
        });
      } catch (err) {
        const exitCode = typeof err.code === 'number' ? err.code : 1;
        return sendJson(res, 200, {
          ok: false,
          exitCode,
          timedOut: Boolean(err.killed),
          durationMs: Date.now() - started,
          stdout: truncateText(String(err.stdout || '')),
          stderr: truncateText(String(err.stderr || err.message || 'Execution failed')),
        });
      }
    }

    if (method === 'GET' && url.pathname === '/files/list') {
      const subPath = url.searchParams.get('path') || '.';
      const target = resolveSafePath(subPath);
      const files = await walkWorkspace(target, WORKSPACE_DIR);
      return sendJson(res, 200, { workspace: WORKSPACE_DIR, files });
    }

    if (method === 'POST' && url.pathname === '/files/read') {
      const body = await readJsonBody(req);
      if (typeof body.path !== 'string' || !body.path.trim()) {
        return sendJson(res, 400, { error: 'Missing "path".' });
      }
      const target = resolveSafePath(body.path);
      const content = await fs.readFile(target, 'utf8');
      return sendJson(res, 200, {
        path: path.relative(WORKSPACE_DIR, target),
        content: truncateText(content, 200000),
      });
    }

    if (method === 'POST' && url.pathname === '/files/write') {
      const body = await readJsonBody(req);
      if (typeof body.path !== 'string' || !body.path.trim()) {
        return sendJson(res, 400, { error: 'Missing "path".' });
      }
      if (typeof body.content !== 'string') {
        return sendJson(res, 400, { error: 'Missing "content" string.' });
      }
      const target = resolveSafePath(body.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, body.content, 'utf8');
      return sendJson(res, 200, {
        ok: true,
        path: path.relative(WORKSPACE_DIR, target),
        bytes: Buffer.byteLength(body.content, 'utf8'),
      });
    }

    if (method === 'POST' && url.pathname === '/files/delete') {
      const body = await readJsonBody(req);
      if (typeof body.path !== 'string' || !body.path.trim()) {
        return sendJson(res, 400, { error: 'Missing "path".' });
      }
      const target = resolveSafePath(body.path);
      if (target === WORKSPACE_DIR) {
        return sendJson(res, 400, { error: 'Cannot delete workspace root.' });
      }
      await fs.rm(target, { recursive: true, force: true });
      return sendJson(res, 200, { ok: true, path: path.relative(WORKSPACE_DIR, target) });
    }

    if (method === 'POST' && url.pathname === '/browser/visit') {
      const body = await readJsonBody(req);
      const targetUrl = String(body.url || '').trim();
      if (!isSafeBrowserUrl(targetUrl)) {
        return sendJson(res, 400, { error: 'Invalid or disallowed URL (http/https only).' });
      }

      try {
        const { chromium } = await import('playwright-core');
        const browser = await chromium.launch({
          headless: true,
          args: ['--no-sandbox', '--disable-dev-shm-usage'],
        });
        try {
          const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
          await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
          const title = await page.title();
          const text = await page.evaluate(() => (document.body?.innerText || '').slice(0, 6000));
          const screenshotBuffer = await page.screenshot({ type: 'png', fullPage: false });
          return sendJson(res, 200, {
            ok: true,
            url: page.url(),
            title,
            text,
            screenshotBase64: screenshotBuffer.toString('base64'),
            engine: 'playwright-chromium',
          });
        } finally {
          await browser.close();
        }
      } catch (pwErr) {
        return sendJson(res, 502, {
          ok: false,
          error: `Playwright unavailable or failed: ${pwErr.message || String(pwErr)}`,
        });
      }
    }

    return sendJson(res, 404, { error: 'Route not found.' });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Internal sandbox error.' });
  }
});

fs.mkdir(WORKSPACE_DIR, { recursive: true })
  .then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`[NEXUS Sandbox] Control server listening on :${PORT} (workspace: ${WORKSPACE_DIR})`);
    });
  })
  .catch((err) => {
    console.error('[NEXUS Sandbox] Failed to initialize workspace:', err);
    process.exit(1);
  });
