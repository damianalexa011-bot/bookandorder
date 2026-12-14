export const CFG = window.CONFIG;
export const db = window.supabase.createClient(CFG.url, CFG.key);
export const app = document.getElementById('app');

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = c => '€' + (c / 100).toFixed(2);
export const cents = v => Math.round(parseFloat(String(v).replace(',', '.')) * 100);
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const form = f => Object.fromEntries(new FormData(f));
export const accent = c => document.documentElement.style.setProperty('--accent', c);

const MESSAGES = {
  closed: 'Sorry, we are not taking orders right now.',
  bad_type: 'That order type is not available.',
  bad_name: 'Please enter your name.',
  bad_phone: 'Please enter a valid phone number.',
  bad_address: 'Please enter your delivery address.',
  bad_table: 'Please enter your table number.',
  bad_cart: 'Please check your basket.',
  item_unavailable: 'Something in your basket is no longer available. Reload the page.',
  too_many: 'Too many requests. Please call us instead.',
  slot_taken: 'That time has just been taken. Please choose another.',
  too_late: 'It is too late to cancel online. Please call the shop.',
  no_user: 'No user with that email. Create it in Supabase > Authentication first.',
  bad_minutes: 'Enter a duration between 5 and 720 minutes.'
};
export const nice = e => MESSAGES[e?.message] || e?.message || 'Something went wrong.';

export function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text; t.setAttribute('role', 'status');
  document.body.append(t);
  setTimeout(() => t.remove(), 4500);
}

// throws on error so nothing fails silently
export async function run(query) {
  const { data, error } = await query;
  if (error) { toast(nice(error)); error.shown = true; throw error; }
  return data;
}

export const fmtTime = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));
export const fmtDay = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d));
export const isoDay = (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function notFound(msg = 'Page not found') {
  app.innerHTML = `<main class="wrap"><h1>${esc(msg)}</h1><p><a href="/">Back to home</a></p></main>`;
}
