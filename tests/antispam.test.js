const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createApp } = require('../server');

function startTestApp(opts = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-antispam-'));
  const uploadsDir = path.join(tmpDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const { app, store } = createApp({
    dataDir: tmpDir,
    uploadsDir,
    seedDemo: false,
    orderIpLimit: 2,
    orderIpWindowMs: 60_000,
    orderGlobalLimit: 10,
    orderGlobalWindowMs: 60_000,
    telegram: { botToken: '', chatId: '' },
    ...opts,
  });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        store,
        close: () =>
          new Promise((done) => {
            server.close(() => {
              try {
                fs.rmSync(tmpDir, { recursive: true, force: true });
              } catch {
                // ignore cleanup errors on Windows
              }
              done();
            });
          }),
      });
    });
  });
}

test('honeypot silently drops bot orders without persisting to DB', async () => {
  const ctx = await startTestApp();
  try {
    const fd = new FormData();
    fd.append('customerName', 'Spam Bot');
    fd.append('contact', '@spambot');
    fd.append('description', 'buy cheap stuff');
    fd.append('website', 'https://spam.example');
    const res = await fetch(`${ctx.baseUrl}/api/orders`, { method: 'POST', body: fd });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.order.code, 'БП-000');
    assert.equal(ctx.store.getPublicState().activeOrders.length, 0);
  } finally {
    await ctx.close();
  }
});

test('per-IP order rate limit returns 429 after threshold', async () => {
  const ctx = await startTestApp({ orderIpLimit: 2 });
  try {
    for (let i = 0; i < 2; i += 1) {
      const fd = new FormData();
      fd.append('customerName', 'Студент');
      fd.append('contact', '@student');
      fd.append('description', `Заказ ${i + 1}`);
      const res = await fetch(`${ctx.baseUrl}/api/orders`, { method: 'POST', body: fd });
      assert.equal(res.status, 201);
    }
    const fd3 = new FormData();
    fd3.append('customerName', 'Студент');
    fd3.append('contact', '@student');
    fd3.append('description', 'Заказ 3');
    const res3 = await fetch(`${ctx.baseUrl}/api/orders`, { method: 'POST', body: fd3 });
    assert.equal(res3.status, 429);
    assert.ok(res3.headers.get('retry-after'));
  } finally {
    await ctx.close();
  }
});
