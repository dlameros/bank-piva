export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function pluralizeRu(n, one, few, many) {
  const num = Number(n);
  if (!Number.isFinite(num)) return many;
  if (Math.floor(num) !== num) return few;
  const abs = Math.abs(num) % 100;
  const last = abs % 10;
  if (abs >= 11 && abs <= 19) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

export function beerWord(n) {
  return pluralizeRu(n, 'банка', 'банки', 'банок');
}

export function beerWordGenitive(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 'банок';
  if (Math.floor(num) !== num) return 'банки';
  const abs = Math.abs(num) % 100;
  const last = abs % 10;
  if (abs >= 11 && abs <= 19) return 'банок';
  return last === 1 ? 'банки' : 'банок';
}

export function orderWord(n) {
  return pluralizeRu(n, 'заказ', 'заказа', 'заказов');
}

export function fileWord(n) {
  return pluralizeRu(n, 'файл', 'файла', 'файлов');
}

export function formatBeerNum(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(1).replace('.', ',');
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(/\.00$/, '')} МБ`;
}

export function formatDateRu(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
}

export const STATUS_LABELS = {
  pending: 'Ждёт ответа',
  priced: 'Оценён',
  in_progress: 'Берусь',
  completed: 'Исполнено',
  rejected: 'Не берусь',
};

export function tinyCanSvg() {
  return `<svg class="tiny-can" viewBox="0 0 36 48" aria-hidden="true">
    <rect x="4" y="6" width="28" height="37" rx="5" fill="#F0C156" stroke="#231A16" stroke-width="2.5"/>
    <rect x="4" y="20" width="28" height="9" fill="#B8332A" stroke="#231A16" stroke-width="1.8"/>
    <rect x="6" y="3" width="24" height="5" rx="2" fill="#E0E4E8" stroke="#231A16" stroke-width="2"/>
    <rect x="6" y="42" width="24" height="3.5" rx="1.5" fill="#C9CFD8" stroke="#231A16" stroke-width="1.8"/>
    <circle cx="18" cy="24.5" r="3.4" fill="#FBF4E1" stroke="#231A16" stroke-width="1.4"/>
  </svg>`;
}

export function renderBeerCluster(amount) {
  const num = Number(amount) || 0;
  if (num >= 6) {
    const crates = Math.floor(num / 6);
    const rest = Math.round((num - crates * 6));
    let html = `<img src="/assets/beer-crate.png" alt="Упаковка 6 банок" class="crate-mini" />`;
    if (crates > 1) html += `<span class="scan-pill">×${crates}</span>`;
    for (let i = 0; i < Math.min(rest, 3); i += 1) {
      html += tinyCanSvg();
    }
    return html;
  }
  const count = Math.max(1, Math.min(Math.round(num), 5));
  return Array.from({ length: count }, () => tinyCanSvg()).join('');
}

export function contactHref(contact) {
  const raw = String(contact || '').trim();
  if (raw.startsWith('@') && raw.length > 2) {
    return `https://t.me/${encodeURIComponent(raw.slice(1))}`;
  }
  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }
  if (/^(t\.me|vk\.com)\//i.test(raw)) {
    return `https://${raw}`;
  }
  return null;
}

export function extBadge(name) {
  const idx = String(name || '').lastIndexOf('.');
  if (idx === -1) return 'FILE';
  return String(name).slice(idx + 1, idx + 5).toUpperCase();
}
