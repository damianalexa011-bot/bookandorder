import { db, app, $, $$, esc, money, form, run, notFound, accent, nice, toast, fmtTime, fmtDay, isoDay, addDays } from './core.js';

export async function barberPage(biz) {
  const [services, staff] = await Promise.all([
    run(db.from('services').select('*').eq('business_id', biz.id).eq('available', true).order('name')),
    run(db.from('staff').select('*').eq('business_id', biz.id).eq('available', true).order('name'))
  ]);
  const today = isoDay(new Date(), biz.timezone);
  const ready = biz.accepting && services.length && staff.length;
  app.innerHTML = `<header class="shop"><h1>${esc(biz.name)}</h1><p class="muted">${esc(biz.address)} ${esc(biz.phone)}</p></header>
  <main class="wrap narrow">${ready ? `<form id="book" class="card">
    <label>Service<select name="service">${services.map(s => `<option value="${s.id}">${esc(s.name)} · ${s.minutes} min · ${money(s.price_cents)}</option>`).join('')}</select></label>
    <label>Barber<select name="staff">${staff.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <label>Date<input type="date" name="date" required min="${today}" max="${addDays(today, 60)}" value="${today}"></label>
    <div id="slots" class="slots" aria-live="polite"></div>
    <label>Name<input name="name" required maxlength="60" autocomplete="name"></label>
    <label>Phone<input name="phone" type="tel" required autocomplete="tel"></label>
    <p class="small muted">Your details are used only for your appointment. Pay at the shop.</p>
    <button class="primary" id="send" disabled>Choose a time</button></form>`
    : '<p class="banner">Online booking is not available right now. Please call the shop.</p>'}</main>`;
  if (!ready) return;

  const f = $('#book');
  let picked = null, request = 0;
  async function slots() {
    const mine = ++request;
    picked = null; $('#send').disabled = true; $('#send').textContent = 'Choose a time';
    const list = f.date.value ? await run(db.rpc('get_slots', { p_business: biz.id, p_service: f.service.value, p_staff: f.staff.value, p_date: f.date.value })) : [];
    if (mine !== request) return; // an older answer arrived late
    $('#slots').innerHTML = list.map(t => `<button type="button" class="slot" data-t="${esc(t)}">${fmtTime(t, biz.timezone)}</button>`).join('')
      || '<p class="muted">No free times on this day.</p>';
    $$('.slot').forEach(b => b.onclick = () => {
      $$('.slot').forEach(x => x.classList.remove('on'));
      b.classList.add('on'); picked = b.dataset.t;
      $('#send').disabled = false; $('#send').textContent = `Book ${fmtDay(picked, biz.timezone)} at ${fmtTime(picked, biz.timezone)}`;
    });
  }
  f.service.onchange = f.staff.onchange = f.date.onchange = slots;
  f.onsubmit = async e => {
    e.preventDefault();
    if (!picked) return;
    const v = form(f);
    $('#send').disabled = true;
    const { data, error } = await db.rpc('book', { p_business: biz.id, p_service: v.service, p_staff: v.staff, p_start: picked, p_name: v.name, p_phone: v.phone });
    if (error) { toast(nice(error)); await slots(); return; }
    location.href = '/booking/' + data;
  };
  await slots();
}

export async function bookingPage(token) {
  const a = await run(db.rpc('get_booking', { p_token: token }));
  if (!a) return notFound('Booking not found');
  accent(a.accent);
  const title = { booked: 'You are booked', cancelled: 'Booking cancelled', done: 'Completed', no_show: 'Missed appointment', blocked: 'Booking' }[a.status];
  app.innerHTML = `<main class="wrap narrow"><h1>${esc(a.business)}</h1><div class="card"><h2>${title}</h2>
    <p><b>${fmtDay(a.starts_at, a.timezone)} at ${fmtTime(a.starts_at, a.timezone)}</b></p>
    <p>${esc(a.service)} with ${esc(a.staff)} · ${money(a.price_cents)}</p>
    ${a.status === 'booked' ? '<button id="cancel">Cancel booking</button>' : ''}</div>
    <p class="muted">Save this page's link to view or cancel your booking. ${a.phone ? 'Shop: ' + esc(a.phone) : ''}</p>
    <p><a href="/barber/${esc(a.slug)}">Book again</a></p></main>`;
  const c = $('#cancel');
  if (c) c.onclick = async () => {
    if (!confirm('Cancel this booking?')) return;
    await run(db.rpc('cancel_booking', { p_token: token }));
    await bookingPage(token);
  };
}
