const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const { createApp } = require('../server');

// Minimal pure-JS ZIP builder for valid / macro / encrypted DOCX fixtures
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const comp = e.deflate ? zlib.deflateRawSync(raw) : raw;
    const method = e.deflate ? 8 : 0;
    const flags = e.encrypted ? 1 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, comp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += local.length + nameBuf.length + comp.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function makeDocx({ macro = false, encrypted = false } = {}) {
  const entries = [
    { name: '[Content_Types].xml', data: '<Types/>', deflate: true, encrypted },
    { name: 'docProps/app.xml', data: '<Properties><Pages>14</Pages><Words>3100</Words></Properties>', deflate: true },
    { name: 'word/document.xml', data: '<w:document><w:body><w:p><w:r><w:t>Пример текста курсовой работы по СТО САФУ</w:t></w:r></w:p></w:body></w:document>', deflate: true },
  ];
  if (macro) entries.push({ name: 'word/vbaProject.bin', data: 'macro', deflate: false });
  return buildZip(entries);
}

async function startFixture(t, opts = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bank-piva-test-'));
  const dataDir = path.join(tmpDir, 'data');
  const uploadsDir = path.join(tmpDir, 'uploads');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });

  if (opts.legacyDb) {
    fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(opts.legacyDb, null, 2), 'utf8');
  }

  const ctx = createApp({
    dataDir,
    uploadsDir,
    seedDemo: opts.seedDemo ?? false,
    adminPassword: opts.adminPassword || 'secret123',
  });

  const server = ctx.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    ctx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  let cookie = '';
  async function api(urlPath, { method = 'GET', json, body, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (cookie && !reqHeaders.Cookie) reqHeaders.Cookie = cookie;
    let payload = body;
    if (json !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(json);
    }
    const res = await fetch(`${baseUrl}${urlPath}`, { method, headers: reqHeaders, body: payload });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0];
      if (pair.endsWith('=')) cookie = '';
      else cookie = pair;
    }
    return res;
  }

  async function login(password = 'secret123') {
    const res = await api('/api/admin/login', {
      method: 'POST',
      headers: { 'X-Bank': '1' },
      json: { password },
    });
    return res;
  }

  return { baseUrl, dataDir, uploadsDir, api, login };
}

test('migrates legacy db.json into SQLite accurately', async (t) => {
  const legacyDb = {
    nextOrderNumber: 3,
    adminPasswordHash: null,
    passwordVersion: 'default',
    priceList: [{ id: 'coursework', title: 'Курсовая', beers: 2, note: '', isAddon: false }],
    settings: { siteTitle: 'БАНК ПИВА', beerGoal: 20, bannerText: 'ТЕСТ', footerNote: 'Оплата' },
    orders: [
      {
        id: 'ord-2',
        code: 'БП-002',
        isDemo: false,
        customerName: 'Валя',
        contact: 'vk.com/valya',
        workTypeLabel: 'Заявка',
        description: 'Литература по СТО',
        status: 'completed',
        beerPrice: 3,
        paid: true,
        createdAt: '2026-12-20T10:00:00.000Z',
        completedAt: '2026-12-20T12:00:00.000Z',
      },
      {
        id: 'ord-1',
        code: 'БП-001',
        isDemo: true,
        customerName: 'Дима',
        contact: '@dima',
        workTypeLabel: 'Курсовая',
        description: 'Демо',
        status: 'pending',
        beerPrice: null,
        paid: false,
        createdAt: '2026-12-19T10:00:00.000Z',
      },
    ],
  };
  const { api, dataDir } = await startFixture(t, { legacyDb });
  assert.equal(fs.existsSync(path.join(dataDir, 'bank.sqlite3')), true);

  const res = await api('/api/state');
  assert.equal(res.status, 200);
  const state = await res.json();
  assert.equal(state.stats.totalBeers, 3);
  assert.equal(state.stats.completedCount, 1);
  assert.equal(state.stats.activeCount, 1);
  assert.equal(state.settings.accepting, true);
  assert.equal(state.settings.beerGoal, 20);
  assert.equal('contact' in state.activeOrders[0], false);
  assert.equal('contact' in state.completedOrders[0], false);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('CSRF guards block missing X-Bank, foreign Origin and cross-site Sec-Fetch-Site', async (t) => {
  const { api, login } = await startFixture(t);

  // Login without X-Bank must be 403
  const noHeader = await api('/api/admin/login', { method: 'POST', json: { password: 'secret123' } });
  assert.equal(noHeader.status, 403);

  // Foreign Origin must be 403
  const badOrigin = await api('/api/orders', {
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
    body: new FormData(),
  });
  assert.equal(badOrigin.status, 403);

  // Cross-site Sec-Fetch-Site must be 403
  const badFetchSite = await api('/api/admin/login', {
    method: 'POST',
    headers: { 'X-Bank': '1', 'Sec-Fetch-Site': 'cross-site' },
    json: { password: 'secret123' },
  });
  assert.equal(badFetchSite.status, 403);

  // Valid login succeeds
  const ok = await login();
  assert.equal(ok.status, 200);

  // Admin mutation without X-Bank fails even with valid cookie
  const noXBank = await api('/api/admin/accepting', { method: 'PATCH', json: { accepting: false } });
  assert.equal(noXBank.status, 403);
});

test('strict DOCX validation rejects fake, macro and encrypted DOCX and cleans temp uploads', async (t) => {
  const { api, uploadsDir } = await startFixture(t);

  for (const [label, buf] of [
    ['fake.docx', Buffer.from('not a zip at all')],
    ['macro.docx', makeDocx({ macro: true })],
    ['encrypted.docx', makeDocx({ encrypted: true })],
    ['empty.docx', Buffer.alloc(0)],
  ]) {
    const fd = new FormData();
    fd.append('customerName', 'Тест');
    fd.append('contact', '@tester');
    fd.append('description', label);
    fd.append('files', new File([buf], label, {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }));
    const res = await api('/api/orders', { method: 'POST', body: fd });
    assert.equal(res.status, 400, `Expected 400 for ${label}`);
  }
  assert.equal(fs.readdirSync(uploadsDir).length, 0, 'Temp files must be cleaned up on rejection');

  // Invalid extension rejected
  const badExt = new FormData();
  badExt.append('customerName', 'Тест');
  badExt.append('contact', '@tester');
  badExt.append('files', new File([Buffer.from('echo hi')], 'script.exe'));
  assert.equal((await api('/api/orders', { method: 'POST', body: badExt })).status, 400);
});

test('full lifecycle: simple order, DOCX scan, revision conflict, pause, beer counter, separate file delete', async (t) => {
  const { api, login, uploadsDir } = await startFixture(t);

  // 1. Submit simple order with Cyrillic DOCX filename (including BiDi override char to sanitize)
  const fd = new FormData();
  fd.append('customerName', 'Валя');
  fd.append('contact', 'vk.com/valya');
  fd.append('description', 'Оформить список литературы по СТО');
  fd.append(
    'files',
    new File([makeDocx()], 'курсовая_\u202eфинал.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
  );
  const createRes = await api('/api/orders', { method: 'POST', body: fd });
  assert.equal(createRes.status, 201);
  const { order: pubOrder } = await createRes.json();
  assert.equal(pubOrder.code, 'БП-001');
  assert.equal(pubOrder.customerName, 'Валя');
  assert.equal(pubOrder.request, 'Оформить список литературы по СТО');
  // Backstage fields must NOT leak in public order view
  assert.equal('scanSummaries' in pubOrder, false);
  assert.equal('fileCount' in pubOrder, false);
  assert.equal('contact' in pubOrder, false);
  assert.equal('paid' in pubOrder, false);
  assert.equal(fs.readdirSync(uploadsDir).length, 1);

  // 2. Unauthorized admin access blocked
  assert.equal((await api('/api/admin/orders')).status, 401);

  // 3. Login & inspect admin order (full scan summary IS visible to master)
  assert.equal((await login()).status, 200);
  const listRes = await api('/api/admin/orders');
  const adminData = await listRes.json();
  const order = adminData.orders[0];
  assert.equal(order.revision, 1);
  assert.equal(order.files[0].originalName.includes('\u202e'), false);
  assert.match(order.files[0].scan.summary, /~14 стр\./);

  // 4. Pause intake -> new orders rejected with 409
  const pauseRes = await api('/api/admin/accepting', {
    method: 'PATCH',
    headers: { 'X-Bank': '1' },
    json: { accepting: false },
  });
  assert.equal(pauseRes.status, 200);
  assert.equal((await pauseRes.json()).settings.accepting, false);

  const pausedFd = new FormData();
  pausedFd.append('customerName', 'Опоздавший');
  pausedFd.append('contact', '@late');
  pausedFd.append('description', 'Сделай срочно');
  assert.equal((await api('/api/orders', { method: 'POST', body: pausedFd })).status, 409);

  // Resume intake
  assert.equal((await api('/api/admin/accepting', {
    method: 'PATCH',
    headers: { 'X-Bank': '1' },
    json: { accepting: true },
  })).status, 200);

  // 5. Completing without price fails
  const noPrice = await api(`/api/admin/orders/${order.id}`, {
    method: 'PATCH',
    headers: { 'X-Bank': '1' },
    json: { revision: 1, status: 'completed' },
  });
  assert.equal(noPrice.status, 400);

  // 6. Concurrent edits with same revision -> exactly one 200 and one 409
  const [r1, r2] = await Promise.all([
    api(`/api/admin/orders/${order.id}`, {
      method: 'PATCH',
      headers: { 'X-Bank': '1' },
      json: { revision: 1, status: 'in_progress', beerPrice: 2, adminNote: 'Берусь' },
    }),
    api(`/api/admin/orders/${order.id}`, {
      method: 'PATCH',
      headers: { 'X-Bank': '1' },
      json: { revision: 1, status: 'in_progress', beerPrice: 3, adminNote: 'Берусь 2' },
    }),
  ]);
  assert.deepEqual([r1.status, r2.status].sort((a, b) => a - b), [200, 409]);

  const afterTake = (await (await api('/api/admin/orders')).json()).orders[0];
  assert.equal(afterTake.revision, 2);

  // 7. Complete order -> beer counter updates
  const doneRes = await api(`/api/admin/orders/${order.id}`, {
    method: 'PATCH',
    headers: { 'X-Bank': '1' },
    json: { revision: afterTake.revision, status: 'completed', beerPrice: 3, paid: true, adminNote: 'Исполнено' },
  });
  assert.equal(doneRes.status, 200);
  const doneJson = await doneRes.json();
  assert.equal(doneJson.completedNow, true);
  assert.equal(doneJson.stats.totalBeers, 3);
  assert.equal(doneJson.order.revision, 3);

  // 8. Delete attached file separately -> disk file gone, order & beer counter stay intact, revision bumped!
  const fileId = doneJson.order.files[0].id;
  const delFileRes = await api(`/api/admin/orders/${order.id}/files/${fileId}`, {
    method: 'DELETE',
    headers: { 'X-Bank': '1' },
  });
  assert.equal(delFileRes.status, 200);
  const delFileJson = await delFileRes.json();
  assert.equal(delFileJson.stats.totalBeers, 3);
  assert.equal(delFileJson.order.files.length, 0);
  assert.equal(delFileJson.order.revision, 4);
  assert.equal(fs.readdirSync(uploadsDir).length, 0);

  // 9. Reject another order and verify it appears in rejectedOrders
  const rfd = new FormData();
  rfd.append('customerName', 'Олег');
  rfd.append('contact', '@oleg');
  rfd.append('description', 'Диплом за час');
  const rejCreate = await (await api('/api/orders', { method: 'POST', body: rfd })).json();
  const rejPatch = await api(`/api/admin/orders/${rejCreate.order.id}`, {
    method: 'PATCH',
    headers: { 'X-Bank': '1' },
    json: { status: 'rejected', adminNote: 'Не берусь — нереальный срок' },
  });
  assert.equal(rejPatch.status, 200);

  const pubState = await (await api('/api/state')).json();
  assert.equal(pubState.stats.totalBeers, 3);
  assert.equal(pubState.rejectedOrders.length, 1);
  assert.equal(pubState.rejectedOrders[0].reply, 'Не берусь — нереальный срок');

  // 10. Local offline fonts and assets served cleanly
  for (const asset of [
    '/assets/fonts/Oswald.ttf',
    '/assets/fonts/Inter.ttf',
    '/assets/beer-can-hero.png',
    '/assets/beer-crate.png',
    '/assets/mascot-poster.png',
  ]) {
    assert.equal((await api(asset)).status, 200, asset);
  }

  // 11. Private SQLite path returns 404 and SPA fallback returns 200 HTML
  const dbRes = await api('/data/bank.sqlite3');
  assert.equal(dbRes.status, 404);
  assert.equal((await api('/uploads/secret.docx')).status, 404);
  const spaRes = await api('/order');
  assert.equal(spaRes.status, 200);
  assert.match(await spaRes.text(), /БАНК ПИВА/);
});
