import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

function acquireFreePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close((err) => {
        if (err) reject(err);
        else resolvePort(port);
      });
    });
  });
}

function startDevServer(port) {
  return new Promise((resolveServer, reject) => {
    const child = spawn(process.execPath, [resolve(repoRoot, 'tools/serve.js')], {
      cwd: repoRoot,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        reject(new Error(`tools/serve.js did not become ready in time. stdout=${stdout} stderr=${stderr}`));
      }
    }, 5000);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (!settled && stdout.includes(`127.0.0.1:${port}`)) {
        settled = true;
        clearTimeout(timer);
        resolveServer(child);
      }
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('exit', (code, signal) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            `tools/serve.js exited early (code=${code}, signal=${signal}). stdout=${stdout} stderr=${stderr}`,
          ),
        );
      }
    });
  });
}

function stopChild(child) {
  return new Promise((resolveStop) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolveStop();
      return;
    }
    const forceTimer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 2000);
    child.once('exit', () => {
      clearTimeout(forceTimer);
      resolveStop();
    });
    child.kill('SIGTERM');
  });
}

function httpGetRaw(port, rawPath) {
  return new Promise((resolveRes, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path: rawPath,
        method: 'GET',
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolveRes({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('tools/serve.js serves allowed static assets with no-store and blocks disallowed or traversal paths', async (t) => {
  const port = await acquireFreePort();
  const child = await startDevServer(port);
  t.after(async () => {
    await stopChild(child);
  });

  const rootRes = await httpGetRaw(port, '/');
  assert.equal(rootRes.status, 200);
  assert.match(String(rootRes.headers['content-type'] || ''), /text\/html/i);
  assert.match(String(rootRes.headers['cache-control'] || ''), /no-store/i);
  assert.match(rootRes.body, /<!doctype html>/i);

  const jsRes = await httpGetRaw(port, '/src/main.js');
  assert.equal(jsRes.status, 200);
  assert.match(String(jsRes.headers['content-type'] || ''), /javascript/i);
  assert.match(String(jsRes.headers['cache-control'] || ''), /no-store/i);

  // 组合根直接依赖的引擎与客户端入口、各样式层全部可服务
  for (const path of [
    '/src/engine/MatchEngine.js',
    '/src/client/app.js',
    '/styles/tokens.css',
    '/styles/base.css',
    '/styles/arena.css',
    '/styles/picker.css',
    '/styles/rules.css',
    '/styles/settings.css',
    '/styles/title.css',
  ]) {
    const res = await httpGetRaw(port, path);
    assert.equal(res.status, 200, `${path} should be served`);
    assert.match(String(res.headers['cache-control'] || ''), /no-store/i, `${path} no-store`);
    if (path.endsWith('.js')) {
      assert.match(String(res.headers['content-type'] || ''), /javascript/i, `${path} js mime`);
    } else {
      assert.match(String(res.headers['content-type'] || ''), /text\/css/i, `${path} css mime`);
    }
  }

  // legacy 单体样式已删除，必须 404
  const legacyRes = await httpGetRaw(port, '/styles/game.css');
  assert.equal(legacyRes.status, 404);

  const pkgRes = await httpGetRaw(port, '/package.json');
  assert.equal(pkgRes.status, 404);

  const parentTraversalRes = await httpGetRaw(port, '/../package.json');
  assert.equal(parentTraversalRes.status, 404);

  const nestedTraversalRes = await httpGetRaw(port, '/src/../package.json');
  assert.equal(nestedTraversalRes.status, 404);
});
