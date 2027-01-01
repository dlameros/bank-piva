const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const multer = require('multer');

const { createStore } = require('./lib/store');
const { scanFile, validateDocx, sanitizeFilename } = require('./lib/scanner');
const { createAuth } = require('./lib/auth');
const { createTelegramNotifier } = require('./lib/telegram');

const ALLOWED_EXTS = new Set([
  '.pdf', '.doc', '.docx', '.odt', '.rtf', '.txt', '.md', '.csv',
  '.ppt', '.pptx', '.xls', '.xlsx',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.heic',
  '.zip', '.rar', '.7z',
]);

function decodeOriginalFilename(rawName) {
  if (!rawName) return 'file';
  try {
    const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
    if (decoded.includes('\ufffd')) return sanitizeFilename(rawName);
    return sanitizeFilename(decoded);
  } catch {
    return sanitizeFilename(rawName);
  }
}

function sanitizeString(val, maxLen = 400) {
  return String(val || '').replace(/\0/g, '').trim().slice(0, maxLen);
}

function cleanupTempFiles(files) {
  for (const f of files || []) {
    try {
      if (f?.path && fs.existsSync(f.path)) fs.unlinkSync(f.path);
    } catch {
      // ignore cleanup errors
    }
  }
}

function createApp(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, 'data');
  const uploadsDir = options.uploadsDir || path.join(__dirname, 'uploads');
  const seedDemo = options.seedDemo !== undefined ? options.seedDemo : false;

  const store = createStore({ dataDir, uploadsDir, seedDemo });
  const auth = createAuth({ dataDir, defaultPassword: options.adminPassword });
  const telegram = createTelegramNotifier(options.telegram || {});
  const app = express();
  // Trust local reverse proxy (Caddy on 127.0.0.1) so req.ip reflects the real client IP
  app.set('trust proxy', 'loopback');

  // Lightweight order anti-spam (checked before multer so blocked spam never hits disk)
  const orderIpLimit = options.orderIpLimit ?? 5;
  const orderIpWindowMs = options.orderIpWindowMs ?? 10 * 60 * 1000;
  const orderGlobalLimit = options.orderGlobalLimit ?? 30;
  const orderGlobalWindowMs = options.orderGlobalWindowMs ?? 60 * 60 * 1000;
  const orderHitsByIp = new Map();
  let orderGlobalHits = [];

  function checkOrderRateLimit(ip) {
    const now = Date.now();
    orderGlobalHits = orderGlobalHits.filter((t) => now - t < orderGlobalWindowMs);
    if (orderGlobalHits.length >= orderGlobalLimit) {
      const retryAfterSec = Math.max(1, Math.ceil((orderGlobalHits[0] + orderGlobalWindowMs - now) / 1000));
      return { allowed: false, retryAfterSec, message: 'Сейчас слишком много заявок. Попробуй чуть позже.' };
    }
    const hits = (orderHitsByIp.get(ip) || []).filter((t) => now - t < orderIpWindowMs);
    if (hits.length >= orderIpLimit) {
      orderHitsByIp.set(ip, hits);
      const retryAfterSec = Math.max(1, Math.ceil((hits[0] + orderIpWindowMs - now) / 1000));
      return { allowed: false, retryAfterSec, message: `Слишком много заявок подряд. Попробуй через ${Math.ceil(retryAfterSec / 60)} мин.` };
    }
    hits.push(now);
    orderHitsByIp.set(ip, hits);
    orderGlobalHits.push(now);
    if (orderHitsByIp.size > 500) {
      for (const [k, arr] of orderHitsByIp) {
        if (!arr.some((t) => now - t < orderIpWindowMs)) orderHitsByIp.delete(k);
      }
    }
    return { allowed: true };
  }

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (req.path.startsWith('/api/') && req.path !== '/api/events') {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  // Same-origin & CSRF protection on mutating API routes
  app.use('/api', (req, res, next) => {
    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (!isMutating) return next();

    const origin = req.headers.origin;
    if (origin) {
      let originHost = null;
      try {
        originHost = new URL(origin).host;
      } catch {
        return res.status(403).json({ error: 'Запрос с недопустимого источника' });
      }
      if (originHost !== req.headers.host) {
        return res.status(403).json({ error: 'Запрос с другого сайта отклонён' });
      }
    }

    const fetchSite = req.headers['sec-fetch-site'];
    if (fetchSite && !['none', 'same-origin'].includes(fetchSite)) {
      return res.status(403).json({ error: 'Межсайтовый запрос отклонён' });
    }

    if (req.path.startsWith('/admin/') && req.headers['x-bank'] !== '1') {
      return res.status(403).json({ error: 'Отсутствует защитный заголовок X-Bank' });
    }
    return next();
  });

  app.use(express.json({ limit: '1mb' }));

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
      const orig = decodeOriginalFilename(file.originalname);
      const ext = path.extname(orig).toLowerCase();
      const safeExt = ALLOWED_EXTS.has(ext) ? ext : '';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  });

  const upload = multer({
    storage,
    limits: {
      files: 8,
      fileSize: 50 * 1024 * 1024,
    },
    fileFilter: (_req, file, cb) => {
      const orig = decodeOriginalFilename(file.originalname);
      const ext = path.extname(orig).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) {
        const err = new Error(`Формат файла "${ext || orig}" не поддерживается`);
        err.status = 400;
        return cb(err);
      }
      return cb(null, true);
    },
  });

  // SSE live clients
  const sseClients = new Set();

  function broadcastUpdate(reason = 'updated') {
    const payload = JSON.stringify({
      type: 'state_updated',
      reason,
      stats: store.computeStats(),
      accepting: store.getSettings().accepting,
      timestamp: Date.now(),
    });
    for (const res of sseClients) {
      try {
        res.write(`data: ${payload}\n\n`);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(
      `data: ${JSON.stringify({ type: 'hello', stats: store.computeStats(), accepting: store.getSettings().accepting })}\n\n`,
    );
    sseClients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  function isAuthenticatedAdmin(req) {
    const session = auth.getSessionFromRequest(req);
    if (!session || session.role !== 'admin') return false;
    const { passwordVersion } = store.getAuthState();
    return session.pv === passwordVersion;
  }

  function requireAdmin(req, res, next) {
    if (!isAuthenticatedAdmin(req)) {
      return res.status(401).json({ error: 'Нужен вход в кабинет мастера' });
    }
    return next();
  }

  function verifyAdminPassword(password) {
    const { adminPasswordHash } = store.getAuthState();
    if (adminPasswordHash) {
      return auth.verifyPasswordHash(password, adminPasswordHash);
    }
    const expected = auth.getDefaultPassword();
    const a = Buffer.from(String(password || ''), 'utf8');
    const b = Buffer.from(String(expected), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  // Public state
  app.get('/api/state', (_req, res) => {
    res.json(store.getPublicState());
  });

  // Create new simplified order
  app.post('/api/orders', (req, res, next) => {
    if (!store.getSettings().accepting) {
      return res.status(409).json({ error: 'Приём заявок сейчас на паузе. Загляни позже!' });
    }
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const rate = checkOrderRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({ error: rate.message });
    }
    upload.array('files', 8)(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Один из файлов больше 50 МБ' });
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
          return res.status(400).json({ error: 'Можно прикрепить не больше 8 файлов за раз' });
        }
        return res.status(err.status || 400).json({ error: err.message || 'Ошибка загрузки файла' });
      }
      return next();
    });
  }, (req, res) => {
    const uploadedFiles = Array.isArray(req.files) ? req.files : [];
    try {
      // Honeypot: silently ignore bot submissions without writing to DB or notifying Telegram
      if (sanitizeString(req.body.website, 200)) {
        cleanupTempFiles(uploadedFiles);
        return res.status(201).json({ order: { code: 'БП-000', status: 'queued' }, stats: store.computeStats() });
      }
      const customerName = sanitizeString(req.body.customerName, 80);
      const contact = sanitizeString(req.body.contact, 120);
      const workTypeId = sanitizeString(req.body.workTypeId, 40);
      const customWorkType = sanitizeString(req.body.customWorkType, 100);
      const urgent = req.body.urgent === 'true' || req.body.urgent === true || req.body.urgent === 'on';
      const deadline = sanitizeString(req.body.deadline, 20);
      const beerPreference = sanitizeString(req.body.beerPreference, 80);
      const description = sanitizeString(req.body.description, 2000);

      if (!customerName || customerName.length < 2) {
        throw Object.assign(new Error('Напиши, кто ты (имя или ник)'), { status: 400 });
      }
      if (!contact || contact.length < 2) {
        throw Object.assign(new Error('Укажи, куда ответить (VK, TG или комната)'), { status: 400 });
      }
      if (!description && uploadedFiles.length === 0) {
        throw Object.assign(new Error('Напиши, что сделать, или прикрепи файл/скан'), { status: 400 });
      }

      const priceList = store.getPriceList();
      const priceItem = workTypeId ? priceList.find((p) => p.id === workTypeId && !p.isAddon) : null;
      const workTypeLabel = priceItem ? priceItem.title : (customWorkType || 'Заявка');

      const scannedFiles = uploadedFiles.map((f) => {
        const originalName = decodeOriginalFilename(f.originalname);
        const ext = path.extname(originalName).toLowerCase();
        let preloadedDocx = null;
        if (ext === '.docx') {
          const check = validateDocx(f.path);
          if (!check.valid) {
            throw Object.assign(new Error(`${originalName}: ${check.error}`), { status: 400 });
          }
          preloadedDocx = check;
        }
        const scan = scanFile(f.path, originalName, f.mimetype, preloadedDocx);
        return {
          id: crypto.randomUUID(),
          originalName,
          storedName: f.filename,
          mimeType: f.mimetype || 'application/octet-stream',
          size: f.size,
          kind: scan.kind,
          scan,
          uploadedAt: new Date().toISOString(),
        };
      });

      const created = store.createOrder({
        customerName,
        contact,
        workTypeId,
        workTypeLabel,
        urgent,
        deadline: /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline : null,
        beerPreference,
        description,
        files: scannedFiles,
      });

      broadcastUpdate('order_created');
      res.status(201).json(created);

      // Fire-and-forget Telegram notification + original documents (never blocks client)
      if (telegram.isConfigured()) {
        const orderForTg = {
          code: created.order?.code || 'БП',
          customerName,
          contact,
          urgent,
          description,
          files: scannedFiles,
        };
        setImmediate(() => {
          telegram.notifyNewOrder(orderForTg, uploadsDir).catch((err) => {
            console.error('[telegram] notify failed:', err?.message || 'error');
          });
        });
      }
    } catch (err) {
      cleanupTempFiles(uploadedFiles);
      res.status(err.status || 500).json({ error: err.message || 'Не удалось сохранить заказ' });
    }
  });

  // Admin auth
  app.get('/api/admin/me', (req, res) => {
    res.json({ authenticated: isAuthenticatedAdmin(req) });
  });

  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const rate = auth.checkLoginRateLimit(ip);
    if (!rate.allowed) {
      return res.status(429).json({
        error: `Слишком много попыток входа. Попробуй через ${rate.retryAfterSec} сек.`,
      });
    }

    const password = String(req.body?.password || '');
    if (!verifyAdminPassword(password)) {
      auth.recordLoginFailure(ip);
      return res.status(401).json({ error: 'Неверный пароль мастера' });
    }

    auth.clearLoginFailures(ip);
    const { passwordVersion } = store.getAuthState();
    const token = auth.createSessionToken(passwordVersion);
    auth.setSessionCookie(res, token);
    res.json({ ok: true, authenticated: true });
  });

  app.post('/api/admin/logout', (_req, res) => {
    auth.clearSessionCookie(res);
    res.json({ ok: true });
  });

  // Admin data
  app.get('/api/admin/orders', requireAdmin, (_req, res) => {
    const { adminPasswordHash } = store.getAuthState();
    res.json({
      ...store.getAdminState(),
      usingDefaultPassword: !adminPasswordHash && !process.env.ADMIN_PASSWORD && !options.adminPassword,
    });
  });

  // Admin update order (with optimistic revision check)
  app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
    try {
      const result = store.updateOrder(req.params.id, {
        revision: req.body?.revision,
        beerPrice: req.body?.beerPrice,
        status: req.body?.status,
        paid: req.body?.paid,
        adminNote: req.body?.adminNote !== undefined ? sanitizeString(req.body.adminNote, 1000) : undefined,
        workTypeLabel: req.body?.workTypeLabel !== undefined ? sanitizeString(req.body.workTypeLabel, 100) : undefined,
      });
      broadcastUpdate(result.completedNow ? 'order_completed' : 'order_updated');
      res.json(result);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Ошибка обновления заказа', code: err.code });
    }
  });

  // Admin delete whole order
  app.delete('/api/admin/orders/:id', requireAdmin, (req, res) => {
    try {
      const result = store.deleteOrder(req.params.id);
      broadcastUpdate('order_deleted');
      res.json(result);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Не удалось удалить заказ' });
    }
  });

  // Admin delete single attached file without deleting the order
  app.delete('/api/admin/orders/:orderId/files/:fileId', requireAdmin, (req, res) => {
    try {
      const result = store.deleteOrderFile(req.params.orderId, req.params.fileId);
      broadcastUpdate('file_deleted');
      res.json(result);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Не удалось удалить файл' });
    }
  });

  // Admin wipe demo orders
  app.post('/api/admin/clear-demo', requireAdmin, (_req, res) => {
    const result = store.clearDemoOrders();
    broadcastUpdate('demo_cleared');
    res.json(result);
  });

  // Admin protected download / preview
  app.get('/api/admin/orders/:orderId/files/:fileId', requireAdmin, (req, res) => {
    const file = store.getOrderFile(req.params.orderId, req.params.fileId);
    if (!file) return res.status(404).json({ error: 'Файл не найден' });

    const safeStored = path.basename(file.storedName);
    const fullPath = path.join(uploadsDir, safeStored);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'Файл отсутствует на диске' });
    }

    const inline = req.query.inline === '1' && ['image', 'pdf', 'text'].includes(file.kind);
    const encodedName = encodeURIComponent(file.originalName).replace(/'/g, '%27');
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodedName}`,
    );
    fs.createReadStream(fullPath).pipe(res);
  });

  // Quick intake pause/resume shortcut
  app.patch('/api/admin/accepting', requireAdmin, (req, res) => {
    if (typeof req.body?.accepting !== 'boolean') {
      return res.status(400).json({ error: 'Укажи true или false для приёма заявок' });
    }
    const result = store.updateSettings({ accepting: req.body.accepting });
    broadcastUpdate('accepting_changed');
    res.json(result);
  });

  // Admin update settings & price list
  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const patch = {};
    if (req.body.beerGoal !== undefined) patch.beerGoal = req.body.beerGoal;
    if (req.body.footerNote !== undefined) patch.footerNote = sanitizeString(req.body.footerNote, 200);
    if (req.body.bannerText !== undefined) patch.bannerText = sanitizeString(req.body.bannerText, 120);
    if (req.body.accepting !== undefined) patch.accepting = Boolean(req.body.accepting);
    if (Array.isArray(req.body.priceList) && req.body.priceList.length > 0 && req.body.priceList.length <= 20) {
      patch.priceList = req.body.priceList.map((item, idx) => ({
        id: sanitizeString(item.id, 40) || `item_${idx + 1}`,
        title: sanitizeString(item.title, 80) || 'Услуга',
        beers: item.beers ?? 1,
        note: sanitizeString(item.note, 80),
        isAddon: Boolean(item.isAddon),
      }));
    }
    const result = store.updateSettings(patch);
    broadcastUpdate('settings_updated');
    res.json(result);
  });

  // Admin change password
  app.post('/api/admin/password', requireAdmin, (req, res) => {
    const newPassword = String(req.body?.newPassword || '').trim();
    if (newPassword.length < 4 || newPassword.length > 64) {
      return res.status(400).json({ error: 'Новый пароль должен быть от 4 до 64 символов' });
    }
    const nextVersion = store.setAdminPasswordHash(auth.hashPassword(newPassword));
    const token = auth.createSessionToken(nextVersion);
    auth.setSessionCookie(res, token);
    res.json({ ok: true });
  });

  // Static public assets ONLY (uploads/ and data/ are never exposed)
  app.use(express.static(path.join(__dirname, 'public'), {
    index: 'index.html',
    maxAge: 0,
  }));

  app.use((req, res) => {
    if (
      req.path.startsWith('/api/')
      || req.path.startsWith('/data/')
      || req.path.startsWith('/uploads/')
      || req.path.startsWith('/lib/')
      || req.path.startsWith('/tests/')
    ) {
      return res.status(404).json({ error: 'Не найдено' });
    }
    return res.sendFile('index.html', { root: path.join(__dirname, 'public') });
  });

  return { app, store, auth, close: () => store.close() };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  const HOST = process.env.HOST || '0.0.0.0';
  const { app, store } = createApp();

  app.listen(PORT, HOST, () => {
    console.log('\n========================================');
    console.log('  БАНК ПИВА (SQLite) запущен!');
    console.log(`  Локально:  http://localhost:${PORT}`);
    console.log(`  База:      ${store.DB_PATH}`);
    if (!process.env.ADMIN_PASSWORD && !store.getAuthState().adminPasswordHash) {
      console.log('  Пароль мастера по умолчанию: bankpiva');
      console.log('  (смени в Кабинете мастера или через ADMIN_PASSWORD=...)');
    }
    console.log('========================================\n');
  });
}

module.exports = { createApp };
