import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
};

function hostHostname(hostHeader: string | undefined): string {
  const h = (hostHeader ?? '').trim().toLowerCase();
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    return end === -1 ? h : h.slice(0, end + 1);
  }
  return h.split(':', 1)[0] ?? '';
}

function resolveStaticFile(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const parts = rel.split('/').filter(Boolean);
  if (parts.some((p) => p.startsWith('.'))) return null;
  const candidate = path.resolve(root, rel);
  if (candidate !== root && !candidate.startsWith(root + path.sep)) return null;
  if (!existsSync(candidate) || statSync(candidate).isDirectory()) return null;
  return candidate;
}

/** Sert le build Vite (`dist/`) sur le même port Hono que l'API, avec repli SPA sur `index.html`. */
export function mountUiStatic(app: Hono, distDir: string | null | undefined): void {
  if (!distDir) return;
  const root = path.resolve(distDir);
  const indexHtml = path.join(root, 'index.html');
  if (!existsSync(indexHtml)) return;

  app.on(['GET', 'HEAD'], '*', (c) => {
    if (!LOCAL_HOSTS.has(hostHostname(c.req.header('host')))) {
      return c.json({ error: 'Requête non locale refusée' }, 403);
    }
    const pathname = new URL(c.req.url).pathname;
    if (
      pathname === '/api' ||
      pathname.startsWith('/api/') ||
      pathname === '/basemap' ||
      pathname.startsWith('/basemap/')
    ) {
      return c.json({ error: 'Route inconnue' }, 404);
    }

    const found = resolveStaticFile(root, pathname);
    const target = found ?? indexHtml;
    const ext = path.extname(target).toLowerCase();
    const isAsset = path.dirname(target) === path.join(root, 'assets');
    const headers: Record<string, string> = {
      'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    };

    if (c.req.method === 'HEAD') {
      return c.body(null, 200, headers);
    }
    return c.body(readFileSync(target), 200, headers);
  });
}
