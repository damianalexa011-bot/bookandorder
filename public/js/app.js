import { db, app, CFG, esc, notFound, accent, toast, nice } from './core.js';
import { restaurantPage, orderPage } from './restaurant.js';
import { barberPage, bookingPage } from './barber.js';
import { loginPage, dashboard, adminPage } from './owner.js';

async function business(type, slug) {
  const { data, error } = await db.from('businesses').select('*').eq('slug', slug).eq('type', type).eq('active', true).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  accent(data.accent);
  document.title = data.name;
  return data;
}

function home() {
  app.innerHTML = `<main class="wrap hero">
    <h1>${esc(CFG.brand)}</h1>
    <p class="lead">Online ordering for restaurants and online booking for barbers. Your own page, no commission per order.</p>
    <p>To join, write to <a href="mailto:${esc(CFG.contact)}">${esc(CFG.contact)}</a>.</p>
    <footer><a class="muted small" href="/login">Login</a></footer></main>`;
}

// errors from buttons and forms are never silent
addEventListener('unhandledrejection', e => {
  e.preventDefault();
  console.warn(e.reason);
  if (!e.reason?.shown) toast(nice(e.reason));
});

async function route() {
  const [a, b] = location.pathname.split('/').filter(Boolean);
  try {
    if (!a) return home();
    if (a === 'login') return await loginPage();
    if (a === 'dashboard') return await dashboard(b);
    if (a === 'admin') return await adminPage();
    if (a === 'order' && b) return await orderPage(b);
    if (a === 'booking' && b) return await bookingPage(b);
    if ((a === 'restaurant' || a === 'barber') && b) {
      const biz = await business(a, b.toLowerCase());
      if (!biz) return notFound('This business was not found');
      return await (a === 'restaurant' ? restaurantPage(biz) : barberPage(biz));
    }
    notFound();
  } catch (e) {
    console.error(e);
    notFound('Could not load. Check your connection and reload.');
  }
}
route();
