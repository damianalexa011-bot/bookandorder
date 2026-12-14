import { db, app, $, $$, esc, money, cents, form, run, toast, nice, accent, fmtTime, fmtDay, isoDay, addDays, notFound } from './core.js';

const go = p => location.href = p;
async function session() { const { data } = await db.auth.getSession(); return data.session; }

export async function loginPage() {
  app.innerHTML = `<main class="wrap tiny"><h1>Owner login</h1><form id="login" class="card">
    <label>Email<input name="email" type="email" required autocomplete="username"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="primary">Log in</button></form></main>`;
  $('#login').onsubmit = async e => {
    e.preventDefault();
    const { error } = await db.auth.signInWithPassword(form(e.target));
    if (error) return toast(error.message);
    go('/dashboard');
  };
}

const logoutBtn = '<button id="logout">Log out</button>';
const bindLogout = () => $('#logout').onclick = async () => { await db.auth.signOut(); go('/login'); };

export async function adminPage() {
  if (!await session()) return go('/login');
  if (!await run(db.rpc('is_admin'))) return notFound();
  const list = await run(db.rpc('admin_list'));
  app.innerHTML = `<main class="wrap"><div class="row"><h1>Platform admin</h1><span><a href="/dashboard">Dashboard</a> ${logoutBtn}</span></div>
  <form id="new" class="card grid">
    <label>Business name<input name="name" required maxlength="80"></label>
    <label>URL name<input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="marios-grill"></label>
    <label>Type<select name="type"><option value="restaurant">Restaurant</option><option value="barber">Barber</option></select></label>
    <label>Owner email<input name="email" type="email" required></label>
    <button class="primary">Create</button></form>
  ${list.map(b => `<div class="card row"><div><b>${esc(b.name)}</b> <span class="tag">${b.type}</span><br>
    <a href="/${b.type}/${b.slug}">/${b.type}/${b.slug}</a> <span class="muted">${esc(b.owners || 'no owner')}</span></div>
    <button data-id="${b.id}" data-on="${b.active}">${b.active ? 'Suspend' : 'Activate'}</button></div>`).join('')}</main>`;
  bindLogout();
  $('#new').onsubmit = async e => {
    e.preventDefault(); const v = form(e.target);
    await run(db.rpc('admin_create_business', { p_name: v.name, p_slug: v.slug, p_type: v.type, p_email: v.email }));
    await adminPage();
  };
  $$('[data-id]').forEach(b => b.onclick = async () => {
    await run(db.rpc('admin_set_active', { p_business: b.dataset.id, p_active: b.dataset.on !== 'true' }));
    await adminPage();
  });
}

export async function dashboard(slug) {
  const s = await session();
  if (!s) return go('/login');
  const mine = await run(db.from('business_members').select('business_id').eq('user_id', s.user.id));
  const all = mine.length ? await run(db.from('businesses').select('*').in('id', mine.map(m => m.business_id)).order('name')) : [];
  const admin = await run(db.rpc('is_admin'));
  const biz = all.find(b => b.slug === slug) || all[0];
  if (!biz) {
    if (admin) return go('/admin');
    app.innerHTML = `<main class="wrap"><h1>No business linked to this account yet</h1>${logoutBtn}</main>`;
    return bindLogout();
  }
  accent(biz.accent);
  const tabs = biz.type === 'restaurant' ? { orders: 'Live orders', menu: 'Menu', settings: 'Settings' }
    : { calendar: 'Calendar', services: 'Services & staff', settings: 'Settings' };
  app.innerHTML = `<nav class="top"><b>${esc(biz.name)}</b><div id="tabs">${Object.entries(tabs).map(([k, v]) => `<button data-tab="${k}">${v}</button>`).join('')}</div>
    <div>${all.length > 1 ? `<select id="switch">${all.map(b => `<option value="${b.slug}" ${b.id === biz.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>` : ''}
    ${biz.type === 'restaurant' ? '<button id="sound" class="primary">Turn order sound on</button>' : ''}
    <a href="/${biz.type}/${biz.slug}" target="_blank">Public page</a> ${admin ? '<a href="/admin">Admin</a>' : ''} ${logoutBtn}</div></nav>
    <main class="wrap wide" id="view"></main>`;
  bindLogout();
  if ($('#switch')) $('#switch').onchange = e => go('/dashboard/' + e.target.value);

  if (biz.type === 'restaurant') {
    $('#sound').onclick = async () => {
      audio ||= new AudioContext(); await audio.resume();
      $('#sound').textContent = 'Sound is on'; $('#sound').classList.remove('primary'); beep();
    };
    setInterval(async () => {
      const { data } = await db.from('orders').select('id').eq('business_id', biz.id).eq('status', 'new');
      document.title = data?.length ? `(${data.length}) NEW ORDER` : biz.name;
      if (data?.length) beep();
    }, 5000);
  }

  // one live area at a time; stop the old one when switching tabs
  let stop = () => {};
  const views = { orders: ordersView, menu: menuView, calendar: calendarView, services: servicesView, settings: settingsView };
  async function show(tab) {
    stop(); stop = () => {};
    const view = document.createElement('div');
    $('#view').replaceChildren(view);
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    history.replaceState(null, '', `/dashboard/${biz.slug}#${tab}`);
    stop = await views[tab](view, biz) || stop;
  }
  $$('#tabs button').forEach(b => b.onclick = () => show(b.dataset.tab));
  const first = location.hash.slice(1);
  await show(tabs[first] ? first : Object.keys(tabs)[0]);
}

// reload on any change, plus a timer in case the live connection drops
function live(table, biz, fn, seconds = 20) {
  const ch = db.channel(table + biz.id)
    .on('postgres_changes', { event: '*', schema: 'public', table, filter: 'business_id=eq.' + biz.id }, fn).subscribe();
  const t = setInterval(fn, seconds * 1000);
  return () => { clearInterval(t); db.removeChannel(ch); };
}

// ---------- restaurant: live orders ----------
let audio;
function beep() {
  if (!audio || audio.state !== 'running') return;
  [0, .25, .5].forEach(d => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; g.gain.value = .3; o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + d); o.stop(audio.currentTime + d + .15);
  });
}

export function ticketHTML(o, biz) {
  return `<h2>${esc(biz.name)}</h2><p class="big">#${o.number} ${o.type.toUpperCase()} ${esc(o.table_no)}</p>
    <p>${fmtDay(o.created_at, biz.timezone)} ${fmtTime(o.created_at, biz.timezone)}</p>
    <p><b>${esc(o.customer_name)}</b> ${esc(o.phone)}<br>${esc(o.address)}</p><hr>
    ${o.lines.map(l => `<div class="tl"><b>${l.qty} x ${esc(l.name)}</b><span>${money(l.unit_cents * l.qty)}</span></div>${l.extras.map(x => `<div>&nbsp;+ ${esc(x)}</div>`).join('')}`).join('')}
    <hr>${o.notes ? `<p><b>NOTE: ${esc(o.notes)}</b></p>` : ''}<div class="tl big"><span>TOTAL</span><span>${money(o.total_cents)}</span></div>
    <p>Not a fiscal receipt</p>`;
}

async function ordersView(el, biz) {
  el.innerHTML = `<div class="row"><p id="status" class="muted"></p><span>
    <label class="check"><input type="checkbox" id="acc" ${biz.accepting ? 'checked' : ''}> Accepting orders</label>
    </span></div><div class="board" id="board"></div>`;
  $('#acc', el).onchange = async e => { await run(db.from('businesses').update({ accepting: e.target.checked }).eq('id', biz.id)); biz.accepting = e.target.checked; };

  let orders = [], alive = true;
  async function load() {
    const since = new Date(Date.now() - 36 * 3600e3).toISOString();
    const { data, error } = await db.from('orders').select('*').eq('business_id', biz.id).gte('created_at', since).order('created_at', { ascending: false });
    if (!alive) return;
    $('#status', el).textContent = error ? 'CONNECTION PROBLEM. Orders may be missing.' : 'Updated ' + fmtTime(new Date(), biz.timezone);
    $('#status', el).classList.toggle('banner', !!error);
    if (error) return;
    orders = data;
    draw();
  }
  function draw() {
    const chosen = Object.fromEntries($$('#board article', el).map(a => [a.dataset.id, $('.eta', a)?.value]));
    const cols = [['new', 'New'], ['accepted', 'Preparing'], ['ready', 'Ready'], ['done', 'Done / rejected']];
    $('#board', el).innerHTML = cols.map(([k, title]) => {
      const list = orders.filter(o => k === 'done' ? ['done', 'rejected'].includes(o.status) : o.status === k);
      return `<section><h2>${title} (${list.length})</h2>${list.map(o => `<article class="card ${o.status === 'new' ? 'alert' : ''}" data-id="${o.id}">
        <div class="row"><b>#${o.number} · ${o.type}${o.table_no ? ' ' + esc(o.table_no) : ''}</b><span>${fmtTime(o.created_at, biz.timezone)}</span></div>
        <p>${esc(o.customer_name)} ${o.phone ? `<a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : ''}<br>${esc(o.address)}</p>
        ${o.lines.map(l => `<div>${l.qty} × ${esc(l.name)} <span class="small muted">${esc(l.extras.join(', '))}</span></div>`).join('')}
        ${o.notes ? `<p class="banner">${esc(o.notes)}</p>` : ''}<p class="total">${o.status === 'rejected' ? 'Rejected' : 'Total'} <b>${money(o.total_cents)}</b></p>
        <div class="actions">
          ${o.status === 'new' ? `<select class="eta" aria-label="Minutes">${[15, 20, 30, 45, 60].map(m => `<option value="${m}">${m} min</option>`).join('')}</select>
            <button class="primary" data-to="accepted">Accept</button><button data-to="rejected">Reject</button>` : ''}
          ${o.status === 'accepted' ? '<button class="primary" data-to="ready">Ready</button>' : ''}
          ${o.status === 'ready' ? '<button class="primary" data-to="done">Done</button>' : ''}
          <button class="print">Print</button></div></article>`).join('')}</section>`;
    }).join('');
    $$('#board article', el).forEach(card => {
      const o = orders.find(x => x.id === card.dataset.id);
      if (chosen[o.id] && $('.eta', card)) $('.eta', card).value = chosen[o.id];
      $('.print', card).onclick = () => { $('#ticket').innerHTML = ticketHTML(o, biz); window.print(); };
      $$('[data-to]', card).forEach(b => b.onclick = async () => {
        if (b.dataset.to === 'rejected' && !confirm('Reject this order?')) return;
        const patch = { status: b.dataset.to };
        if (patch.status === 'accepted') patch.eta_minutes = +$('.eta', card).value;
        await run(db.from('orders').update(patch).eq('id', o.id));
        await load();
      });
    });
  }
  await load();
  const off = live('orders', biz, load, 15);
  return () => { alive = false; off(); };
}

// ---------- restaurant: menu ----------
const extrasText = x => (x || []).map(e => `${e.name}=${(e.price_cents / 100).toFixed(2)}`).join(', ');
export function parseExtras(t) {
  return String(t).split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const [name, price = '0'] = s.split('=');
    const c = cents(price.trim() || 0);
    if (!name.trim() || !(c >= 0)) throw new Error('Write extras like: Cheese=1.00, Bacon=1.50');
    return { name: name.trim(), price_cents: c };
  });
}

async function menuView(el, biz) {
  const cats = await run(db.from('categories').select('*').eq('business_id', biz.id).order('sort').order('name'));
  const items = await run(db.from('items').select('*').eq('business_id', biz.id).order('sort').order('name'));
  const reload = () => menuView(el, biz);
  const fields = i => `<label>Name<input name="name" required maxlength="80" value="${esc(i.name)}"></label>
    <label>Price €<input name="price" required type="number" step="0.01" min="0" value="${i.price_cents != null ? (i.price_cents / 100).toFixed(2) : ''}"></label>
    <label>Category<select name="category_id">${cats.map(c => `<option value="${c.id}" ${c.id === i.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label>Description<input name="description" value="${esc(i.description)}"></label>
    <label>Allergens<input name="allergens" value="${esc(i.allergens)}" placeholder="gluten, milk"></label>
    <label>Extras<input name="extras" value="${esc(extrasText(i.extras))}" placeholder="Cheese=1.00, Bacon=1.50"></label>`;
  el.innerHTML = `<form id="cat" class="card grid"><label>New category<input name="name" required maxlength="60" placeholder="Burgers, Drinks…"></label><button class="primary">Add category</button></form>
  ${cats.length ? `<details class="card"><summary>Add a product</summary><form id="item" class="grid">${fields({})}<button class="primary">Add product</button></form></details>` : ''}
  ${cats.map(c => `<div class="row"><h2>${esc(c.name)}</h2><button class="delcat" data-id="${c.id}">Delete category</button></div>
    ${items.filter(i => i.category_id === c.id).map(i => `<details class="card" data-id="${i.id}">
      <summary>${esc(i.name)} · ${money(i.price_cents)} ${i.available ? '' : '<span class="tag">sold out</span>'}</summary>
      <form class="grid edit">${fields(i)}<button class="primary">Save</button>
      <button type="button" class="toggle">${i.available ? 'Mark sold out' : 'Mark available'}</button><button type="button" class="del">Delete</button></form></details>`).join('')}`).join('')}`;
  const read = f => { const v = form(f); return { business_id: biz.id, category_id: v.category_id, name: v.name.trim(), price_cents: cents(v.price), description: v.description, allergens: v.allergens, extras: parseExtras(v.extras) }; };
  const submit = (f, save) => f.onsubmit = async e => {
    e.preventDefault();
    try { await run(save(read(f))); await reload(); } catch (err) { toast(nice(err)); }
  };
  $('#cat', el).onsubmit = async e => { e.preventDefault(); await run(db.from('categories').insert({ business_id: biz.id, name: form(e.target).name.trim(), sort: cats.length })); await reload(); };
  if ($('#item', el)) submit($('#item', el), row => db.from('items').insert(row));
  $$('.delcat', el).forEach(b => b.onclick = async () => { if (confirm('Delete this category and all its products?')) { await run(db.from('categories').delete().eq('id', b.dataset.id)); await reload(); } });
  $$('details[data-id]', el).forEach(d => {
    const i = items.find(x => x.id === d.dataset.id);
    submit($('form', d), row => db.from('items').update(row).eq('id', i.id));
    $('.toggle', d).onclick = async () => { await run(db.from('items').update({ available: !i.available }).eq('id', i.id)); await reload(); };
    $('.del', d).onclick = async () => { if (confirm('Delete ' + i.name + '?')) { await run(db.from('items').delete().eq('id', i.id)); await reload(); } };
  });
}

// ---------- barber: calendar ----------
const toMin = (d, tz) => { const [h, m] = fmtTime(d, tz).split(':').map(Number); return h * 60 + m; };
const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

async function calendarView(el, biz) {
  const tz = biz.timezone;
  const [staff, services] = await Promise.all([
    run(db.from('staff').select('*').eq('business_id', biz.id).order('name')),
    run(db.from('services').select('*').eq('business_id', biz.id).order('name'))
  ]);
  if (!staff.length) { el.innerHTML = '<p class="banner">Add your barbers and services first, in “Services & staff”.</p>'; return; }
  let day = isoDay(new Date(), tz), span = innerWidth < 800 ? 1 : 7, who = staff[0].id, alive = true;
  el.innerHTML = `<div class="row"><span><button id="prev">‹</button> <button id="today">Today</button> <button id="next">›</button></span>
    <span><select id="who">${staff.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
    <select id="span"><option value="1">Day</option><option value="7">Week</option></select></span></div>
    <div id="cal"></div>
    <dialog id="dlg"></dialog>
    <details class="card"><summary>Add walk-in, phone booking or blocked time</summary><form id="add" class="grid">
      <label>Barber<select name="staff">${staff.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <label>Service<select name="service"><option value="">Block time (break, holiday)</option>${services.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <label>Date<input type="date" name="date" required value="${day}"></label><label>Time<input type="time" name="time" required></label>
      <label>Minutes (blocked time)<input type="number" name="minutes" min="5" max="720" value="30"></label>
      <label>Customer<input name="name"></label><label>Phone<input name="phone" type="tel"></label><button class="primary">Save</button></form></details>`;
  $('#span', el).value = span;

  async function load() {
    // a week starts on Monday
    const first = span === 7 ? addDays(day, -((new Date(day + 'T12:00Z').getUTCDay() + 6) % 7)) : day;
    const days = Array.from({ length: span }, (_, i) => addDays(first, i));
    const all = await run(db.from('appointments').select('*').eq('business_id', biz.id).eq('staff_id', who).neq('status', 'cancelled')
      .gte('starts_at', addDays(first, -1) + 'T00:00:00Z').lt('starts_at', addDays(first, span + 1) + 'T00:00:00Z').order('starts_at'));
    if (!alive) return;
    const list = all.filter(a => days.includes(isoDay(a.starts_at, tz)));
    const open = Object.values(biz.hours).flatMap(h => h).map(t => +t.slice(0, 2) * 60 + +t.slice(3));
    const starts = list.map(a => toMin(a.starts_at, tz));
    const from = Math.floor(Math.min(9 * 60, ...open, ...starts) / 60) * 60;
    const to = Math.min(1440, Math.ceil(Math.max(18 * 60, ...open, ...starts.map((s, i) => s + (new Date(list[i].ends_at) - new Date(list[i].starts_at)) / 60000)) / 60) * 60);
    const px = 1.3;
    $('#cal', el).innerHTML = `<div class="cal" style="grid-template-columns:52px repeat(${span},minmax(110px,1fr))">
      <div></div>${days.map(d => `<div class="dh">${fmtDay(d + 'T12:00:00Z', 'UTC')}</div>`).join('')}
      <div class="hours" style="height:${(to - from) * px}px">${Array.from({ length: (to - from) / 60 }, (_, i) => `<span style="top:${i * 60 * px}px">${hhmm(from + i * 60)}</span>`).join('')}</div>
      ${days.map(d => `<div class="col" data-day="${d}" style="height:${(to - from) * px}px;background-size:100% ${60 * px}px">${list.filter(a => isoDay(a.starts_at, tz) === d).map(a => `
        <button class="ev ${a.status}" data-id="${a.id}" style="top:${(toMin(a.starts_at, tz) - from) * px}px;height:${(new Date(a.ends_at) - new Date(a.starts_at)) / 60000 * px - 2}px">
        <b>${fmtTime(a.starts_at, tz)} ${esc(a.customer_name)}</b><br>${esc(a.service_name)}</button>`).join('')}</div>`).join('')}</div>`;
    $$('.col', el).forEach(c => c.onclick = e => {
      if (e.target !== c) return;
      const m = from + Math.floor(e.offsetY / px / 15) * 15;
      const f = $('#add', el); f.closest('details').open = true;
      f.staff.value = who; f.date.value = c.dataset.day; f.time.value = hhmm(m); f.scrollIntoView({ block: 'nearest' });
    });
    $$('.ev', el).forEach(b => b.onclick = () => details(list.find(a => a.id === b.dataset.id)));
  }
  function details(a) {
    const d = $('#dlg', el);
    d.innerHTML = `<h2>${esc(a.customer_name)}</h2><p>${fmtDay(a.starts_at, tz)} ${fmtTime(a.starts_at, tz)}–${fmtTime(a.ends_at, tz)}<br>${esc(a.service_name)} · ${money(a.price_cents)}<br>
      ${a.phone ? `<a href="tel:${esc(a.phone)}">${esc(a.phone)}</a>` : ''}<br>Status: ${a.status.replace('_', ' ')}</p><div class="actions">
      ${a.status === 'blocked' ? '' : '<button data-s="done">Done</button><button data-s="no_show">No show</button>'}<button data-s="cancelled">${a.status === 'blocked' ? 'Unblock' : 'Cancel booking'}</button><button data-s="">Close</button></div>`;
    $$('button', d).forEach(b => b.onclick = async () => {
      if (b.dataset.s) { await run(db.from('appointments').update({ status: b.dataset.s }).eq('id', a.id)); await load(); }
      d.close();
    });
    d.showModal();
  }
  $('#prev', el).onclick = () => { day = addDays(day, -span); load(); };
  $('#next', el).onclick = () => { day = addDays(day, span); load(); };
  $('#today', el).onclick = () => { day = isoDay(new Date(), tz); load(); };
  $('#who', el).onchange = e => { who = e.target.value; load(); };
  $('#span', el).onchange = e => { span = +e.target.value; load(); };
  $('#add', el).onsubmit = async e => {
    e.preventDefault(); const v = form(e.target);
    await run(db.rpc('owner_book', { p_business: biz.id, p_staff: v.staff, p_service: v.service || null, p_local: `${v.date}T${v.time}:00`, p_minutes: +v.minutes || null, p_name: v.name, p_phone: v.phone }));
    toast('Saved'); day = v.date; who = v.staff; $('#who', el).value = who; e.target.reset(); e.target.date.value = day; await load();
  };
  await load();
  const off = live('appointments', biz, load, 30);
  return () => { alive = false; off(); };
}

// ---------- barber: services and staff ----------
async function servicesView(el, biz) {
  const [services, staff] = await Promise.all([
    run(db.from('services').select('*').eq('business_id', biz.id).order('name')),
    run(db.from('staff').select('*').eq('business_id', biz.id).order('name'))
  ]);
  const reload = () => servicesView(el, biz);
  const row = (table, r, text) => `<div class="card row"><span>${text} ${r.available ? '' : '<span class="tag">hidden</span>'}</span>
    <button data-t="${table}" data-id="${r.id}" data-on="${r.available}">${r.available ? 'Hide' : 'Show'}</button></div>`;
  el.innerHTML = `<h2>Services</h2><form id="svc" class="card grid"><label>Name<input name="name" required maxlength="80"></label>
    <label>Minutes<input name="minutes" type="number" min="5" max="480" step="5" value="30" required></label>
    <label>Price €<input name="price" type="number" min="0" step="0.01" required></label><button class="primary">Add service</button></form>
    ${services.map(s => row('services', s, `<b>${esc(s.name)}</b> · ${s.minutes} min · ${money(s.price_cents)}`)).join('')}
    <h2>Barbers</h2><form id="stf" class="card grid"><label>Name<input name="name" required maxlength="60"></label><button class="primary">Add barber</button></form>
    ${staff.map(s => row('staff', s, `<b>${esc(s.name)}</b>`)).join('')}`;
  $('#svc', el).onsubmit = async e => { e.preventDefault(); const v = form(e.target); await run(db.from('services').insert({ business_id: biz.id, name: v.name.trim(), minutes: +v.minutes, price_cents: cents(v.price) })); await reload(); };
  $('#stf', el).onsubmit = async e => { e.preventDefault(); await run(db.from('staff').insert({ business_id: biz.id, name: form(e.target).name.trim() })); await reload(); };
  $$('[data-t]', el).forEach(b => b.onclick = async () => { await run(db.from(b.dataset.t).update({ available: b.dataset.on !== 'true' }).eq('id', b.dataset.id)); await reload(); });
}

// ---------- settings ----------
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
async function settingsView(el, biz) {
  el.innerHTML = `<form id="set" class="card">
    <div class="grid"><label>Name<input name="name" required maxlength="80" value="${esc(biz.name)}"></label>
    <label>Phone<input name="phone" value="${esc(biz.phone)}"></label><label>Address<input name="address" value="${esc(biz.address)}"></label>
    <label>Colour<input name="accent" type="color" value="${esc(biz.accent)}"></label></div>
    <label class="check"><input type="checkbox" name="accepting" ${biz.accepting ? 'checked' : ''}> Accepting ${biz.type === 'barber' ? 'online bookings' : 'orders'}</label>
    ${biz.type === 'restaurant' ? `<label class="check"><input type="checkbox" name="pickup" ${biz.pickup ? 'checked' : ''}> Pickup</label>
      <label class="check"><input type="checkbox" name="delivery" ${biz.delivery ? 'checked' : ''}> Delivery</label>
      <label>Delivery fee €<input name="fee" type="number" min="0" step="0.01" value="${(biz.delivery_fee_cents / 100).toFixed(2)}"></label>` : ''}
    <h2>Opening hours</h2><p class="small muted">Leave both empty for a closed day.</p>
    ${[1, 2, 3, 4, 5, 6, 0].map(d => `<div class="day"><span>${DAYS[d]}</span><input type="time" name="o${d}" value="${biz.hours[d]?.[0] || ''}" aria-label="${DAYS[d]} opens"><input type="time" name="c${d}" value="${biz.hours[d]?.[1] || ''}" aria-label="${DAYS[d]} closes"></div>`).join('')}
    <button class="primary">Save settings</button></form>
    ${biz.type === 'restaurant' ? `<div class="card"><h2>Table QR links</h2><p>Use <code>${esc(location.origin)}/restaurant/${esc(biz.slug)}?table=5</code> in each table's QR code or NFC tag.</p></div>` : ''}`;
  $('#set', el).onsubmit = async e => {
    e.preventDefault(); const v = form(e.target);
    const hours = {};
    for (let d = 0; d < 7; d++) if (v['o' + d] && v['c' + d]) hours[d] = [v['o' + d], v['c' + d]];
    const patch = { name: v.name.trim(), phone: v.phone, address: v.address, accent: v.accent, hours, accepting: !!v.accepting };
    if (biz.type === 'restaurant') Object.assign(patch, { pickup: !!v.pickup, delivery: !!v.delivery, delivery_fee_cents: cents(v.fee || 0) });
    await run(db.from('businesses').update(patch).eq('id', biz.id));
    Object.assign(biz, patch); accent(biz.accent); $('nav.top b').textContent = biz.name; toast('Saved');
  };
}
