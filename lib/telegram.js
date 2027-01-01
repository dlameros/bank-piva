const fs = require('node:fs');
const path = require('node:path');

function formatBytesShort(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} КБ`;
  return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} МБ`;
}

function buildOrderMessage(order) {
  const lines = [
    `🍺 Новый заказ: ${order.code}`,
    `От: ${order.customerName}`,
    `Куда ответить: ${order.contact}`,
  ];
  if (order.urgent) {
    lines.push('⚡ СРОЧНО (+50%)');
  }
  if (order.description) {
    lines.push('', order.description.slice(0, 2000));
  }
  const files = Array.isArray(order.files) ? order.files : [];
  if (files.length > 0) {
    const names = files.map((f) => `${f.originalName} (${formatBytesShort(f.size)})`).join(', ');
    lines.push('', `Файлы (${files.length}): ${names}`);
  } else {
    lines.push('', 'Файлов нет');
  }
  return lines.join('\n').slice(0, 4000);
}

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_RETRY_DELAYS_MS = [500, 1200, 2500, 5000];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatFetchError(err) {
  const base = err?.message || 'error';
  const cause = err?.cause;
  if (!cause) return base;
  const parts = [];
  if (Array.isArray(cause.errors) && cause.errors.length > 0) {
    for (const sub of cause.errors) {
      const tag = [sub?.code || sub?.name, sub?.address].filter(Boolean).join(' ');
      if (tag && !parts.includes(tag)) parts.push(tag);
    }
  } else {
    const tag = [cause.code || cause.name, cause.address].filter(Boolean).join(' ');
    if (tag) parts.push(tag);
  }
  return parts.length > 0 ? `${base} (${parts.join(', ')})` : base;
}

function isRetryableStatus(status) {
  return status === 429 || status >= 500;
}

async function readRetryAfterMs(res) {
  if (res.status !== 429) return 0;
  try {
    const data = await res.json();
    const sec = Number(data?.parameters?.retry_after);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 15000);
  } catch {
    // ignore invalid JSON
  }
  return 0;
}

function createTelegramNotifier(options = {}) {
  const token = String(options.token ?? process.env.TG_BOT_TOKEN ?? '').trim();
  const chatId = String(options.chatId ?? process.env.TG_CHAT_ID ?? '').trim();
  const apiBase = String(options.apiBase ?? process.env.TG_API_BASE ?? 'https://api.telegram.org').replace(/\/+$/, '');
  const fetchFn = options.fetch || globalThis.fetch;
  const maxAttempts = Math.max(1, Number(options.maxAttempts) || DEFAULT_MAX_ATTEMPTS);
  const retryDelaysMs = Array.isArray(options.retryDelaysMs) ? options.retryDelaysMs : DEFAULT_RETRY_DELAYS_MS;
  const sleepFn = options.sleep || sleep;

  function isConfigured() {
    return Boolean(token && chatId && typeof fetchFn === 'function');
  }

  async function withRetry(label, fn) {
    let lastErr = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const result = await fn();
        if (attempt > 1) {
          console.log(`[telegram] ${label} sent on attempt ${attempt}/${maxAttempts}`);
        }
        return result;
      } catch (err) {
        const formatted = formatFetchError(err);
        lastErr = Object.assign(new Error(formatted), {
          retryable: err?.retryable !== false,
        });
        if (!lastErr.retryable || attempt >= maxAttempts) {
          throw lastErr;
        }
        const delayMs = err?.retryAfterMs || retryDelaysMs[attempt - 1] || retryDelaysMs[retryDelaysMs.length - 1] || 1000;
        console.warn(`[telegram] ${label} attempt ${attempt}/${maxAttempts} failed: ${formatted}; retrying in ${delayMs}ms`);
        await sleepFn(delayMs);
      }
    }
    throw lastErr || new Error(`${label} failed`);
  }

  async function sendText(orderCode, text) {
    return withRetry(`${orderCode} sendMessage`, async () => {
      const res = await fetchFn(`${apiBase}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const retryAfterMs = await readRetryAfterMs(res);
        await res.body?.cancel?.().catch(() => {});
        throw Object.assign(new Error(`sendMessage HTTP ${res.status}`), {
          retryable: isRetryableStatus(res.status),
          retryAfterMs,
        });
      }
      await res.body?.cancel?.().catch(() => {});
    });
  }

  async function sendFile(orderCode, fileMeta, uploadsDir) {
    const filePath = path.join(uploadsDir, path.basename(fileMeta.storedName || ''));
    if (!fileMeta.storedName || !fs.existsSync(filePath)) return false;
    const buf = await fs.promises.readFile(filePath);
    const scanNote = fileMeta.scan?.summary ? ` · ${fileMeta.scan.summary}` : '';
    const caption = `${orderCode} · ${fileMeta.originalName} (${formatBytesShort(fileMeta.size)})${scanNote}`.slice(0, 1000);
    await withRetry(`${orderCode} sendDocument ${fileMeta.originalName}`, async () => {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', caption);
      form.append(
        'document',
        new Blob([buf], { type: fileMeta.mimeType || 'application/octet-stream' }),
        fileMeta.originalName || 'file',
      );
      const res = await fetchFn(`${apiBase}/bot${token}/sendDocument`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) {
        const retryAfterMs = await readRetryAfterMs(res);
        await res.body?.cancel?.().catch(() => {});
        throw Object.assign(new Error(`sendDocument HTTP ${res.status}`), {
          retryable: isRetryableStatus(res.status),
          retryAfterMs,
        });
      }
      await res.body?.cancel?.().catch(() => {});
    });
    return true;
  }

  async function notifyNewOrder(order, uploadsDir) {
    if (!isConfigured()) return { skipped: true };
    let textErr = null;
    try {
      await sendText(order.code || 'БП', buildOrderMessage(order));
    } catch (err) {
      textErr = err;
    }
    const files = Array.isArray(order.files) ? order.files : [];
    let filesSent = 0;
    for (const f of files) {
      try {
        if (await sendFile(order.code || 'БП', f, uploadsDir)) {
          filesSent += 1;
        }
      } catch (err) {
        console.error(`[telegram] file ${f.originalName} failed:`, err?.message || 'error');
      }
    }
    if (textErr) throw textErr;
    return { skipped: false, filesSent };
  }

  return { isConfigured, notifyNewOrder, buildOrderMessage };
}

module.exports = { createTelegramNotifier, formatFetchError };
