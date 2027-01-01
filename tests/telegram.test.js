const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTelegramNotifier, formatFetchError } = require('../lib/telegram');

test('formatFetchError includes AggregateError cause details without URLs', () => {
  const err = new TypeError('fetch failed', {
    cause: {
      code: 'ETIMEDOUT',
      errors: [
        { code: 'ETIMEDOUT', address: '149.154.167.99' },
        { code: 'ENETUNREACH', address: '2001:67c:4e8:f004::9' },
      ],
    },
  });
  assert.equal(formatFetchError(err), 'fetch failed (ETIMEDOUT 149.154.167.99, ENETUNREACH 2001:67c:4e8:f004::9)');
});

test('notifyNewOrder retries transient fetch failures and sends Cyrillic file cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-tg-'));
  const storedName = 'test-doc.txt';
  fs.writeFileSync(path.join(tmpDir, storedName), 'Привет из Банка Пива');
  try {
    let textCalls = 0;
    let fileCalls = 0;
    const sleeps = [];
    const notifier = createTelegramNotifier({
      token: 'fake-token',
      chatId: '123456',
      retryDelaysMs: [10, 20, 30],
      sleep: async (ms) => { sleeps.push(ms); },
      fetch: async (url, init) => {
        if (url.endsWith('/sendMessage')) {
          textCalls += 1;
          if (textCalls < 3) {
            throw new TypeError('fetch failed', { cause: { code: 'ETIMEDOUT', address: '149.154.166.110' } });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        fileCalls += 1;
        assert.ok(init.body instanceof FormData);
        const doc = init.body.get('document');
        assert.equal(doc.name, 'Курсовая_СТО.txt');
        if (fileCalls === 1) {
          return new Response('bad gateway', { status: 502 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    const result = await notifier.notifyNewOrder({
      code: 'БП-003',
      customerName: 'даня',
      contact: '@test',
      description: 'тестовый запрос',
      files: [{ originalName: 'Курсовая_СТО.txt', storedName, size: 36, mimeType: 'text/plain' }],
    }, tmpDir);

    assert.deepEqual(result, { skipped: false, filesSent: 1 });
    assert.equal(textCalls, 3);
    assert.equal(fileCalls, 2);
    assert.deepEqual(sleeps, [10, 20, 10]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('notifyNewOrder does not retry HTTP 401 and still tries attachments', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-tg-401-'));
  const storedName = 'doc.txt';
  fs.writeFileSync(path.join(tmpDir, storedName), 'data');
  try {
    let textCalls = 0;
    let fileCalls = 0;
    const notifier = createTelegramNotifier({
      token: 'fake-token',
      chatId: '123456',
      retryDelaysMs: [1, 1],
      sleep: async () => {},
      fetch: async (url) => {
        if (url.endsWith('/sendMessage')) {
          textCalls += 1;
          return new Response('unauthorized', { status: 401 });
        }
        fileCalls += 1;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    await assert.rejects(
      () => notifier.notifyNewOrder({
        code: 'БП-004',
        customerName: 'тест',
        contact: '@test',
        description: 'проверка 401',
        files: [{ originalName: 'doc.txt', storedName, size: 4, mimeType: 'text/plain' }],
      }, tmpDir),
      /sendMessage HTTP 401/,
    );
    assert.equal(textCalls, 1);
    assert.equal(fileCalls, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
