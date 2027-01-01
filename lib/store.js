const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  site_title TEXT NOT NULL,
  headline_top TEXT NOT NULL,
  headline_mid TEXT NOT NULL,
  headline_accent TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  footer_note TEXT NOT NULL,
  banner_text TEXT NOT NULL,
  contact_left TEXT NOT NULL,
  contact_right TEXT NOT NULL,
  beer_goal INTEGER NOT NULL DEFAULT 30 CHECK (beer_goal BETWEEN 1 AND 9999),
  accepting INTEGER NOT NULL DEFAULT 1 CHECK (accepting IN (0, 1))
);

CREATE TABLE IF NOT EXISTS price_items (
  id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  title TEXT NOT NULL,
  beers REAL NOT NULL DEFAULT 1 CHECK (beers >= 0 AND beers <= 999),
  note TEXT NOT NULL DEFAULT '',
  is_addon INTEGER NOT NULL DEFAULT 0 CHECK (is_addon IN (0, 1))
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  customer_name TEXT NOT NULL,
  contact TEXT NOT NULL,
  work_type_id TEXT NOT NULL DEFAULT '',
  work_type_label TEXT NOT NULL DEFAULT 'Заявка',
  urgent INTEGER NOT NULL DEFAULT 0 CHECK (urgent IN (0, 1)),
  deadline TEXT,
  beer_preference TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  demo_file_summaries TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'priced', 'in_progress', 'completed', 'rejected')),
  beer_price REAL CHECK (beer_price IS NULL OR (beer_price >= 0 AND beer_price <= 999)),
  paid INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1)),
  admin_note TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  priced_at TEXT,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS order_files (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  kind TEXT NOT NULL,
  scan_json TEXT NOT NULL,
  uploaded_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_order_files_order ON order_files(order_id);
`;

function defaultPriceList() {
  return [
    { id: 'coursework', title: 'Курсовая работа', beers: 1, note: '', isAddon: false },
    { id: 'practice', title: 'Отчёт по практике', beers: 2, note: '', isAddon: false },
    { id: 'diploma', title: 'Диплом / ВКР по СТО САФУ', beers: 6, note: '(упаковка)', isAddon: false },
    { id: 'normocontrol', title: 'Исправление нормоконтроля', beers: 1, note: '', isAddon: false },
    { id: 'references', title: 'Список литературы и сноски', beers: 1, note: '', isAddon: false },
    { id: 'titlepage', title: 'Титульник, рамки, штампы', beers: 1, note: '', isAddon: false },
    { id: 'urgent', title: 'Срочно / за одну ночь', beers: 1, note: '(+ ящик если совсем плохо)', isAddon: true },
  ];
}

function defaultSettings() {
  return {
    siteTitle: 'БАНК ПИВА',
    headlineTop: 'ОФОРМЛЮ',
    headlineMid: 'ПО СТО САФУ',
    headlineAccent: 'ЗА БАНКУ ПИВА',
    subtitle: 'Нормоконтроль и оформление студенческих работ по СТО САФУ',
    footerNote: 'Оплата принимается в банках (0.5л, светлое / нефильтованное)',
    bannerText: 'СТО САФУ — БЫСТРО, ЧЁТКО, ПО ГОСТУ',
    contactLeft: 'Обращаться в ЛС',
    contactRight: 'Писать в личку',
    beerGoal: 30,
    accepting: true,
  };
}

function createDemoOrders() {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  return [
    {
      id: crypto.randomUUID(),
      code: 'БП-001',
      isDemo: true,
      customerName: 'Дмитрий В.',
      contact: '@dima_demo',
      workTypeId: 'coursework',
      workTypeLabel: 'Курсовая работа',
      urgent: false,
      deadline: '2026-12-14',
      beerPreference: 'Светлое 0.5л',
      description: 'Поправить отступы, содержание и нумерацию рисунков по СТО САФУ (демо-заказ).',
      files: [],
      demoFileSummaries: ['~28 стр. · 5 840 слов'],
      status: 'completed',
      beerPrice: 1,
      paid: true,
      adminNote: 'Всё чётко по ГОСТу, автосодержание собрано!',
      revision: 1,
      createdAt: new Date(now - 9 * day).toISOString(),
      pricedAt: new Date(now - 9 * day + 3600000).toISOString(),
      completedAt: new Date(now - 8 * day).toISOString(),
    },
    {
      id: crypto.randomUUID(),
      code: 'БП-002',
      isDemo: true,
      customerName: 'Алина С.',
      contact: '@alina_demo',
      workTypeId: 'practice',
      workTypeLabel: 'Отчёт по практике',
      urgent: false,
      deadline: '2026-12-18',
      beerPreference: 'Нефильтованное',
      description: 'Дневник, таблицы с переносом заголовков и список источников (демо-заказ).',
      files: [],
      demoFileSummaries: ['PDF · ~22 стр.', 'Скан · 1200×1600'],
      status: 'completed',
      beerPrice: 2,
      paid: true,
      adminNote: 'Пересобрал таблицы и подписи приложений, прошло нормоконтроль с первого раза.',
      revision: 1,
      createdAt: new Date(now - 6 * day).toISOString(),
      pricedAt: new Date(now - 6 * day + 7200000).toISOString(),
      completedAt: new Date(now - 5 * day).toISOString(),
    },
    {
      id: crypto.randomUUID(),
      code: 'БП-003',
      isDemo: true,
      customerName: 'Игорь М.',
      contact: '@igor_demo',
      workTypeId: 'diploma',
      workTypeLabel: 'Диплом / ВКР по СТО САФУ',
      urgent: false,
      deadline: '2026-12-21',
      beerPreference: 'Упаковка светлого',
      description: 'Полный нормоконтроль ВКР: титульник, рамки, 48 источников, сноски и формулы (демо-заказ).',
      files: [],
      demoFileSummaries: ['~74 стр. · 18 200 слов'],
      status: 'completed',
      beerPrice: 6,
      paid: true,
      adminNote: '6 банок — упаковка! Весь диплом приведён в идеал, удачной защиты!',
      revision: 1,
      createdAt: new Date(now - 4 * day).toISOString(),
      pricedAt: new Date(now - 4 * day + 3600000).toISOString(),
      completedAt: new Date(now - 2 * day).toISOString(),
    },
    {
      id: crypto.randomUUID(),
      code: 'БП-004',
      isDemo: true,
      customerName: 'Кирилл Т.',
      contact: '@kirill_demo',
      workTypeId: 'normocontrol',
      workTypeLabel: 'Исправление нормоконтроля',
      urgent: true,
      deadline: '2026-12-24',
      beerPreference: 'На твой вкус',
      description: 'Вернули с кафедры с 15 замечаниями, завтра утром сдача (демо-заказ).',
      files: [],
      demoFileSummaries: ['~36 стр. · 7 400 слов', 'Скан · 1080×1920'],
      status: 'in_progress',
      beerPrice: 2,
      paid: false,
      adminNote: 'Срочность +1 банка, взял в работу — к утру будет готово.',
      revision: 1,
      createdAt: new Date(now - 1 * day).toISOString(),
      pricedAt: new Date(now - 20 * 3600000).toISOString(),
      completedAt: null,
    },
    {
      id: crypto.randomUUID(),
      code: 'БП-005',
      isDemo: true,
      customerName: 'Мария П.',
      contact: '@masha_demo',
      workTypeId: 'references',
      workTypeLabel: 'Список литературы и сноски',
      urgent: false,
      deadline: '2026-12-27',
      beerPreference: 'Светлое',
      description: 'Нужно оформить 35 источников и квадратные ссылки в тексте (демо-заказ).',
      files: [],
      demoFileSummaries: ['~19 стр. · 4 150 слов'],
      status: 'pending',
      beerPrice: null,
      paid: false,
      adminNote: '',
      revision: 1,
      createdAt: new Date(now - 5 * 3600000).toISOString(),
      pricedAt: null,
      completedAt: null,
    },
  ];
}

function roundBeers(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 10) / 10;
}

function formatOrderCode(num) {
  return `БП-${String(num).padStart(3, '0')}`;
}

function parseCodeSeq(code, fallback) {
  const m = String(code || '').match(/(\d+)$/);
  return m ? parseInt(m[1], 10) : fallback;
}

function safeJsonParse(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function createStore({ dataDir, uploadsDir, seedDemo = true } = {}) {
  const DATA_DIR = dataDir || path.join(__dirname, '..', 'data');
  const UPLOADS_DIR = uploadsDir || path.join(__dirname, '..', 'uploads');
  const DB_PATH = path.join(DATA_DIR, 'bank.sqlite3');
  const LEGACY_JSON_PATH = path.join(DATA_DIR, 'db.json');

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });

  const dbExisted = fs.existsSync(DB_PATH);
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA secure_delete = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 8000;');
  db.exec(SCHEMA);

  function withTx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  function setMeta(key, value) {
    db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
      key,
      String(value),
    );
  }

  function getMeta(key, fallback = null) {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
    return row ? row.value : fallback;
  }

  function insertSettings(cfg) {
    const s = { ...defaultSettings(), ...(cfg || {}) };
    db.prepare(`
      INSERT INTO settings (
        id, site_title, headline_top, headline_mid, headline_accent,
        subtitle, footer_note, banner_text, contact_left, contact_right,
        beer_goal, accepting
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        site_title = excluded.site_title,
        headline_top = excluded.headline_top,
        headline_mid = excluded.headline_mid,
        headline_accent = excluded.headline_accent,
        subtitle = excluded.subtitle,
        footer_note = excluded.footer_note,
        banner_text = excluded.banner_text,
        contact_left = excluded.contact_left,
        contact_right = excluded.contact_right,
        beer_goal = excluded.beer_goal,
        accepting = excluded.accepting
    `).run(
      s.siteTitle,
      s.headlineTop,
      s.headlineMid,
      s.headlineAccent,
      s.subtitle,
      s.footerNote,
      s.bannerText,
      s.contactLeft,
      s.contactRight,
      Math.max(1, Math.min(9999, Math.round(Number(s.beerGoal) || 30))),
      s.accepting === false ? 0 : 1,
    );
  }

  function replacePriceList(items) {
    db.prepare('DELETE FROM price_items').run();
    const stmt = db.prepare(
      'INSERT INTO price_items(id, sort_order, title, beers, note, is_addon) VALUES(?, ?, ?, ?, ?, ?)',
    );
    items.forEach((item, idx) => {
      stmt.run(
        item.id || `item_${idx + 1}`,
        idx,
        item.title || 'Услуга',
        roundBeers(item.beers ?? 1),
        item.note || '',
        item.isAddon ? 1 : 0,
      );
    });
  }

  function insertOrderRow(order, seqNum) {
    db.prepare(`
      INSERT INTO orders (
        id, seq, code, is_demo, customer_name, contact, work_type_id, work_type_label,
        urgent, deadline, beer_preference, description, demo_file_summaries, status,
        beer_price, paid, admin_note, revision, created_at, priced_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      order.id,
      seqNum,
      order.code || formatOrderCode(seqNum),
      order.isDemo ? 1 : 0,
      order.customerName,
      order.contact,
      order.workTypeId || '',
      order.workTypeLabel || 'Заявка',
      order.urgent ? 1 : 0,
      order.deadline || null,
      order.beerPreference || '',
      order.description || '',
      JSON.stringify(Array.isArray(order.demoFileSummaries) ? order.demoFileSummaries : []),
      order.status || 'pending',
      order.beerPrice !== null && order.beerPrice !== undefined ? roundBeers(order.beerPrice) : null,
      order.paid ? 1 : 0,
      order.adminNote || '',
      Number.isInteger(order.revision) && order.revision >= 1 ? order.revision : 1,
      order.createdAt || new Date().toISOString(),
      order.pricedAt || null,
      order.completedAt || null,
    );

    if (Array.isArray(order.files) && order.files.length) {
      const fStmt = db.prepare(`
        INSERT INTO order_files(
          id, order_id, original_name, stored_name, mime_type, size, kind, scan_json, uploaded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const f of order.files) {
        fStmt.run(
          f.id,
          order.id,
          f.originalName,
          f.storedName,
          f.mimeType || 'application/octet-stream',
          Number(f.size) || 0,
          f.kind || 'other',
          JSON.stringify(f.scan || { kind: f.kind || 'other', summary: 'Файл сохранён' }),
          f.uploadedAt || new Date().toISOString(),
        );
      }
    }
  }

  function bootstrap() {
    const initialized = getMeta('initialized', null);
    if (initialized) return;

    withTx(() => {
      if (!dbExisted && fs.existsSync(LEGACY_JSON_PATH)) {
        const legacy = safeJsonParse(fs.readFileSync(LEGACY_JSON_PATH, 'utf8'), null);
        if (legacy && typeof legacy === 'object') {
          insertSettings(legacy.settings);
          replacePriceList(Array.isArray(legacy.priceList) && legacy.priceList.length ? legacy.priceList : defaultPriceList());
          setMeta('admin_password_hash', legacy.adminPasswordHash || '');
          setMeta('password_version', legacy.passwordVersion || 'default');

          let maxSeq = 0;
          const legacyOrders = Array.isArray(legacy.orders) ? [...legacy.orders].reverse() : [];
          legacyOrders.forEach((o, idx) => {
            const seq = parseCodeSeq(o.code, idx + 1);
            const finalSeq = seq > maxSeq ? seq : maxSeq + 1;
            maxSeq = Math.max(maxSeq, finalSeq);
            insertOrderRow(o, finalSeq);
          });
          const nextNum = Math.max(Number(legacy.nextOrderNumber) || 1, maxSeq + 1);
          setMeta('next_order_number', String(nextNum));
          setMeta('initialized', 'migrated-json');
          return;
        }
      }

      insertSettings(defaultSettings());
      replacePriceList(defaultPriceList());
      setMeta('admin_password_hash', '');
      setMeta('password_version', 'default');

      if (seedDemo) {
        const demos = createDemoOrders();
        demos.forEach((o, idx) => insertOrderRow(o, idx + 1));
        setMeta('next_order_number', String(demos.length + 1));
      } else {
        setMeta('next_order_number', '1');
      }
      setMeta('initialized', 'fresh');
    });
  }

  bootstrap();

  function removeStoredFile(storedName) {
    if (!storedName) return;
    const safeName = path.basename(storedName);
    const fullPath = path.join(UPLOADS_DIR, safeName);
    try {
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch {
      // Ignore cleanup errors
    }
  }

  function getSettings() {
    const row = db.prepare('SELECT * FROM settings WHERE id = 1').get();
    if (!row) return defaultSettings();
    return {
      siteTitle: row.site_title,
      headlineTop: row.headline_top,
      headlineMid: row.headline_mid,
      headlineAccent: row.headline_accent,
      subtitle: row.subtitle,
      footerNote: row.footer_note,
      bannerText: row.banner_text,
      contactLeft: row.contact_left,
      contactRight: row.contact_right,
      beerGoal: row.beer_goal,
      accepting: Boolean(row.accepting),
    };
  }

  function getPriceList() {
    return db
      .prepare('SELECT * FROM price_items ORDER BY sort_order ASC, rowid ASC')
      .all()
      .map((r) => ({
        id: r.id,
        title: r.title,
        beers: roundBeers(r.beers),
        note: r.note,
        isAddon: Boolean(r.is_addon),
      }));
  }

  function mapFileRow(f) {
    return {
      id: f.id,
      originalName: f.original_name,
      storedName: f.stored_name,
      mimeType: f.mime_type,
      size: f.size,
      kind: f.kind,
      scan: safeJsonParse(f.scan_json, { kind: f.kind, summary: 'Файл' }),
      uploadedAt: f.uploaded_at,
    };
  }

  function mapOrderRow(row, filesByOrder) {
    return {
      id: row.id,
      seq: row.seq,
      code: row.code,
      isDemo: Boolean(row.is_demo),
      customerName: row.customer_name,
      contact: row.contact,
      workTypeId: row.work_type_id,
      workTypeLabel: row.work_type_label,
      urgent: Boolean(row.urgent),
      deadline: row.deadline || null,
      beerPreference: row.beer_preference || '',
      description: row.description || '',
      demoFileSummaries: safeJsonParse(row.demo_file_summaries, []),
      files: filesByOrder.get(row.id) || [],
      status: row.status,
      beerPrice: row.beer_price !== null && row.beer_price !== undefined ? roundBeers(row.beer_price) : null,
      paid: Boolean(row.paid),
      adminNote: row.admin_note || '',
      revision: row.revision,
      createdAt: row.created_at,
      pricedAt: row.priced_at || null,
      completedAt: row.completed_at || null,
    };
  }

  function loadAllOrders() {
    const fileRows = db.prepare('SELECT * FROM order_files ORDER BY uploaded_at ASC').all();
    const filesByOrder = new Map();
    for (const f of fileRows) {
      if (!filesByOrder.has(f.order_id)) filesByOrder.set(f.order_id, []);
      filesByOrder.get(f.order_id).push(mapFileRow(f));
    }
    return db
      .prepare('SELECT * FROM orders ORDER BY created_at DESC, seq DESC')
      .all()
      .map((r) => mapOrderRow(r, filesByOrder));
  }

  function getOrderById(id) {
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!row) return null;
    const files = db
      .prepare('SELECT * FROM order_files WHERE order_id = ? ORDER BY uploaded_at ASC')
      .all(id)
      .map(mapFileRow);
    const map = new Map([[id, files]]);
    return mapOrderRow(row, map);
  }

  function computeStats() {
    const row = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'completed' AND beer_price IS NOT NULL THEN beer_price ELSE 0 END), 0) AS totalBeers,
        COALESCE(SUM(CASE WHEN status = 'completed' AND paid = 1 AND beer_price IS NOT NULL THEN beer_price ELSE 0 END), 0) AS paidBeers,
        COALESCE(SUM(CASE WHEN status IN ('priced', 'in_progress') AND beer_price IS NOT NULL THEN beer_price ELSE 0 END), 0) AS pipelineBeers,
        COUNT(CASE WHEN status = 'completed' THEN 1 END) AS completedCount,
        COUNT(CASE WHEN status IN ('pending', 'priced', 'in_progress') THEN 1 END) AS activeCount,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pendingCount,
        COUNT(CASE WHEN status = 'rejected' THEN 1 END) AS rejectedCount,
        COUNT(*) AS totalOrdersCount,
        COALESCE(MAX(CASE WHEN status = 'completed' AND beer_price IS NOT NULL THEN beer_price ELSE 0 END), 0) AS biggestOrderBeers,
        COUNT(CASE WHEN is_demo = 1 THEN 1 END) AS demoCount
      FROM orders
    `).get();

    const settings = getSettings();
    const totalBeers = roundBeers(row.totalBeers);
    const totalLiters = Math.round(totalBeers * 0.5 * 10) / 10;
    const totalCrates = Math.floor(totalBeers / 6);
    const remainderCans = roundBeers(totalBeers - totalCrates * 6);
    const beerGoal = Math.max(1, Number(settings.beerGoal) || 30);

    return {
      totalBeers,
      paidBeers: roundBeers(row.paidBeers),
      pipelineBeers: roundBeers(row.pipelineBeers),
      totalLiters,
      totalCrates,
      remainderCans,
      completedCount: row.completedCount,
      activeCount: row.activeCount,
      pendingCount: row.pendingCount,
      rejectedCount: row.rejectedCount,
      totalOrdersCount: row.totalOrdersCount,
      biggestOrderBeers: roundBeers(row.biggestOrderBeers),
      beerGoal,
      goalProgressPct: Math.min(100, Math.round((totalBeers / beerGoal) * 100)),
      demoCount: row.demoCount,
    };
  }

  function toPublicOrder(order) {
    // Public view stays strictly minimal — backstage details (files, scans, contacts, paid flags) stay in Admin only.
    const isGeneric = !order.workTypeLabel || order.workTypeLabel === 'Заявка';
    const request = (order.description && order.description.trim())
      ? order.description.trim()
      : (isGeneric ? 'Заявка' : order.workTypeLabel);

    return {
      id: order.id,
      code: order.code,
      customerName: order.customerName,
      request: request.slice(0, 140),
      status: order.status,
      beerPrice: order.beerPrice !== null && order.beerPrice !== undefined ? roundBeers(order.beerPrice) : null,
      reply: order.status !== 'completed' ? (order.adminNote || '') : '',
      createdAt: order.createdAt,
      completedAt: order.completedAt || null,
    };
  }

  function getPublicState() {
    const orders = loadAllOrders();
    const completedOrders = orders
      .filter((o) => o.status === 'completed')
      .sort((a, b) => new Date(b.completedAt || b.createdAt) - new Date(a.completedAt || a.createdAt))
      .map(toPublicOrder);
    const activeOrders = orders
      .filter((o) => ['pending', 'priced', 'in_progress'].includes(o.status))
      .map(toPublicOrder);
    const rejectedOrders = orders
      .filter((o) => o.status === 'rejected')
      .map(toPublicOrder);

    return {
      stats: computeStats(),
      settings: getSettings(),
      priceList: getPriceList(),
      completedOrders,
      activeOrders,
      rejectedOrders,
    };
  }

  function getAdminState() {
    return {
      orders: loadAllOrders(),
      stats: computeStats(),
      priceList: getPriceList(),
      settings: getSettings(),
    };
  }

  function createOrder(data) {
    return withTx(() => {
      const settings = getSettings();
      if (!settings.accepting) {
        const err = new Error('Приём заявок сейчас на паузе. Загляни позже!');
        err.status = 409;
        throw err;
      }
      const nextSeq = parseInt(getMeta('next_order_number', '1'), 10) || 1;
      const order = {
        id: crypto.randomUUID(),
        code: formatOrderCode(nextSeq),
        isDemo: false,
        customerName: data.customerName,
        contact: data.contact,
        workTypeId: data.workTypeId || '',
        workTypeLabel: data.workTypeLabel || 'Заявка',
        urgent: Boolean(data.urgent),
        deadline: data.deadline || null,
        beerPreference: data.beerPreference || '',
        description: data.description || '',
        demoFileSummaries: [],
        files: data.files || [],
        status: 'pending',
        beerPrice: null,
        paid: false,
        adminNote: '',
        revision: 1,
        createdAt: new Date().toISOString(),
        pricedAt: null,
        completedAt: null,
      };
      insertOrderRow(order, nextSeq);
      setMeta('next_order_number', String(nextSeq + 1));
      return { order: toPublicOrder(order), stats: computeStats() };
    });
  }

  function updateOrder(id, patch) {
    const allowedStatuses = new Set(['pending', 'priced', 'in_progress', 'completed', 'rejected']);

    return withTx(() => {
      const existing = getOrderById(id);
      if (!existing) {
        const err = new Error('Заказ не найден');
        err.status = 404;
        throw err;
      }

      if (patch.revision !== undefined && patch.revision !== null) {
        const expected = Number(patch.revision);
        if (!Number.isInteger(expected) || expected !== existing.revision) {
          const err = new Error('Заказ уже изменился в другой вкладке. Обнови список и попробуй ещё раз.');
          err.status = 409;
          err.code = 'REVISION_CONFLICT';
          throw err;
        }
      }

      const prevStatus = existing.status;
      let nextPrice = existing.beerPrice;
      if (patch.beerPrice !== undefined) {
        if (patch.beerPrice === null || patch.beerPrice === '') {
          nextPrice = null;
        } else {
          const parsed = Number(String(patch.beerPrice).replace(',', '.'));
          if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999) {
            const err = new Error('Цена в банках должна быть числом от 0 до 999');
            err.status = 400;
            throw err;
          }
          nextPrice = roundBeers(parsed);
        }
      }

      let nextStatus = existing.status;
      if (patch.status !== undefined) {
        if (!allowedStatuses.has(patch.status)) {
          const err = new Error('Неизвестный статус');
          err.status = 400;
          throw err;
        }
        if (patch.status === 'completed' && (nextPrice === null || nextPrice === undefined)) {
          const err = new Error('Сначала укажи цену в банках пива перед завершением заказа');
          err.status = 400;
          throw err;
        }
        if (patch.status === 'priced' && (nextPrice === null || nextPrice === undefined)) {
          const err = new Error('Назови цену в банках пива');
          err.status = 400;
          throw err;
        }
        nextStatus = patch.status;
      }

      const nextPaid = patch.paid !== undefined ? Boolean(patch.paid) : existing.paid;
      const nextNote = patch.adminNote !== undefined ? patch.adminNote : existing.adminNote;
      const nextWorkTypeLabel = patch.workTypeLabel || existing.workTypeLabel;

      let nextPricedAt = existing.pricedAt;
      if (nextPrice !== null && !nextPricedAt) {
        nextPricedAt = new Date().toISOString();
      } else if ((nextStatus === 'priced' || nextStatus === 'in_progress') && !nextPricedAt) {
        nextPricedAt = new Date().toISOString();
      }

      let nextCompletedAt = existing.completedAt;
      if (nextStatus === 'completed' && !nextCompletedAt) {
        nextCompletedAt = new Date().toISOString();
      } else if (nextStatus !== 'completed') {
        nextCompletedAt = null;
      }

      db.prepare(`
        UPDATE orders
        SET status = ?, beer_price = ?, paid = ?, admin_note = ?, work_type_label = ?,
            priced_at = ?, completed_at = ?, revision = revision + 1
        WHERE id = ?
      `).run(
        nextStatus,
        nextPrice,
        nextPaid ? 1 : 0,
        nextNote,
        nextWorkTypeLabel,
        nextPricedAt,
        nextCompletedAt,
        id,
      );

      const updated = getOrderById(id);
      return {
        order: updated,
        stats: computeStats(),
        completedNow: prevStatus !== 'completed' && nextStatus === 'completed',
      };
    });
  }

  function deleteOrder(id) {
    const filesToDelete = withTx(() => {
      const existing = getOrderById(id);
      if (!existing) {
        const err = new Error('Заказ не найден');
        err.status = 404;
        throw err;
      }
      db.prepare('DELETE FROM orders WHERE id = ?').run(id);
      return existing.files || [];
    });
    for (const f of filesToDelete) removeStoredFile(f.storedName);
    return { ok: true, stats: computeStats() };
  }

  function deleteOrderFile(orderId, fileId) {
    const result = withTx(() => {
      const row = db
        .prepare('SELECT id, stored_name FROM order_files WHERE id = ? AND order_id = ?')
        .get(fileId, orderId);
      if (!row) {
        const err = new Error('Файл не найден');
        err.status = 404;
        throw err;
      }
      db.prepare('DELETE FROM order_files WHERE id = ?').run(fileId);
      db.prepare('UPDATE orders SET revision = revision + 1 WHERE id = ?').run(orderId);
      const updatedOrder = getOrderById(orderId);
      return { storedName: row.stored_name, order: updatedOrder, stats: computeStats() };
    });
    removeStoredFile(result.storedName);
    return { ok: true, order: result.order, stats: result.stats };
  }

  function getOrderFile(orderId, fileId) {
    const row = db
      .prepare('SELECT * FROM order_files WHERE id = ? AND order_id = ?')
      .get(fileId, orderId);
    if (!row) return null;
    return mapFileRow(row);
  }

  function clearDemoOrders() {
    const filesToDelete = [];
    const removedCount = withTx(() => {
      const demos = db.prepare('SELECT id FROM orders WHERE is_demo = 1').all();
      for (const d of demos) {
        const files = db.prepare('SELECT stored_name FROM order_files WHERE order_id = ?').all(d.id);
        for (const f of files) filesToDelete.push(f.stored_name);
      }
      const res = db.prepare('DELETE FROM orders WHERE is_demo = 1').run();
      return res.changes;
    });
    for (const name of filesToDelete) removeStoredFile(name);
    return { ok: true, removedCount, stats: computeStats() };
  }

  function updateSettings(patch) {
    return withTx(() => {
      const current = getSettings();
      const next = { ...current };
      if (patch.beerGoal !== undefined) {
        const goal = Number(patch.beerGoal);
        if (Number.isFinite(goal) && goal >= 1 && goal <= 9999) {
          next.beerGoal = Math.round(goal);
        }
      }
      if (patch.footerNote !== undefined) next.footerNote = patch.footerNote;
      if (patch.bannerText !== undefined) next.bannerText = patch.bannerText;
      if (patch.accepting !== undefined) next.accepting = Boolean(patch.accepting);
      insertSettings(next);

      if (Array.isArray(patch.priceList) && patch.priceList.length > 0 && patch.priceList.length <= 20) {
        replacePriceList(patch.priceList);
      }
      return {
        ok: true,
        settings: getSettings(),
        priceList: getPriceList(),
        stats: computeStats(),
      };
    });
  }

  function getAuthState() {
    const hash = getMeta('admin_password_hash', '') || null;
    const passwordVersion = getMeta('password_version', 'default') || 'default';
    return { adminPasswordHash: hash, passwordVersion };
  }

  function setAdminPasswordHash(hash) {
    const nextVersion = crypto.randomUUID();
    withTx(() => {
      setMeta('admin_password_hash', hash);
      setMeta('password_version', nextVersion);
    });
    return nextVersion;
  }

  function close() {
    db.close();
  }

  return {
    UPLOADS_DIR,
    DB_PATH,
    getSettings,
    getPriceList,
    getPublicState,
    getAdminState,
    computeStats,
    createOrder,
    updateOrder,
    deleteOrder,
    deleteOrderFile,
    getOrderFile,
    clearDemoOrders,
    updateSettings,
    getAuthState,
    setAdminPasswordHash,
    close,
  };
}

module.exports = {
  createStore,
  roundBeers,
  formatOrderCode,
  defaultPriceList,
};
