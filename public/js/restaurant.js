import { db, app, $, $$, esc, money, form, run, notFound, accent, nice, toast } from './core.js';

export async function restaurantPage(biz) {
  const [cats, items, open] = await Promise.all([
    run(db.from('categories').select('*').eq('business_id', biz.id).order('sort').order('name')),
    run(db.from('items').select('*').eq('business_id', biz.id).eq('available', true).order('sort').order('name')),
    run(db.rpc('open_now', { p_business: biz.id }))
  ]);
  const table = new URLSearchParams(location.search).get('table') || '';
  const types = table ? [['table', 'Table ' + table]] : [
    ...(biz.pickup ? [['pickup', 'Pickup']] : []),
    ...(biz.delivery ? [['delivery', 'Delivery +' + money(biz.delivery_fee_cents)]] : [])];
  const cart = [];
  const orderable = open && types.length > 0;

  app.innerHTML = `
  <header class="shop"><h1>${esc(biz.name)}</h1>
    <p class="muted">${esc(biz.address)} ${esc(biz.phone)}</p>
    ${orderable ? '' : '<p class="banner">Closed for online orders right now. You can still see the menu.</p>'}</header>
  <main class="wrap menu">
    <section>${cats.map(c => {
      const list = items.filter(i => i.category_id === c.id);
      return list.length ? `<h2>${esc(c.name)}</h2>` + list.map(i => `
        <article class="item" data-id="${i.id}">
          <div><h3>${esc(i.name)}</h3><p class="muted">${esc(i.description)}</p>
          ${i.allergens ? `<p class="small muted">Allergens: ${esc(i.allergens)}</p>` : ''}
          ${orderable ? (i.extras || []).map(x => `<label class="check"><input type="checkbox" value="${esc(x.name)}"> ${esc(x.name)} +${money(x.price_cents)}</label>`).join('') : ''}</div>
          <div class="buy"><b>${money(i.price_cents)}</b>${orderable ? '<button class="add">Add</button>' : ''}</div>
        </article>`).join('') : '';
    }).join('') || '<p class="muted">The menu is being prepared.</p>'}</section>
    ${orderable ? `<aside class="card" id="basket"><h2>Your order</h2><div id="lines"></div>
      <form id="checkout">
        <label>How<select name="type">${types.map(t => `<option value="${t[0]}">${esc(t[1])}</option>`).join('')}</select></label>
        <label>Name<input name="name" required maxlength="60" autocomplete="name"></label>
        ${table ? '' : '<label>Phone<input name="phone" type="tel" required autocomplete="tel"></label>'}
        <label id="addr">Delivery address<input name="address" maxlength="200" autocomplete="street-address"></label>
        <label>Notes<textarea name="notes" maxlength="300"></textarea></label>
        <p class="total">Total <b id="total"></b></p>
        <p class="small muted">Pay on ${table ? 'your table' : 'collection or delivery'}. Your details are used only for this order.</p>
        <button class="primary" id="send">Send order</button>
      </form></aside>
      <a class="fab" href="#basket" id="fab" hidden></a>` : ''}
  </main>`;
  if (!orderable) return;

  const f = $('#checkout');
  const draw = () => {
    const sum = cart.reduce((s, l) => s + l.unit * l.qty, 0);
    const delivery = f.type.value === 'delivery';
    $('#addr').hidden = !delivery;
    f.address.required = delivery;
    $('#lines').innerHTML = cart.map((l, n) => `<div class="line"><span>${l.qty} × ${esc(l.name)}
      <span class="small muted">${esc(l.extras.join(', '))}</span></span>
      <span>${money(l.unit * l.qty)} <button type="button" class="x" data-n="${n}" aria-label="Remove one">−</button></span></div>`).join('')
      || '<p class="muted">Basket is empty.</p>';
    $('#total').textContent = money(sum + (delivery && cart.length ? biz.delivery_fee_cents : 0));
    $('#send').disabled = !cart.length;
    $$('.x').forEach(b => b.onclick = () => { const n = +b.dataset.n; if (--cart[n].qty < 1) cart.splice(n, 1); draw(); });
    $('#fab').hidden = !cart.length;
    $('#fab').textContent = `View order · ${money(sum)}`;
  };
  $$('.add').forEach(btn => btn.onclick = () => {
    const el = btn.closest('.item');
    const item = items.find(i => i.id === el.dataset.id);
    const extras = $$('input:checked', el).map(c => c.value);
    const unit = item.price_cents + (item.extras || []).filter(x => extras.includes(x.name)).reduce((s, x) => s + x.price_cents, 0);
    const same = cart.find(l => l.item_id === item.id && l.extras.join() === extras.join());
    if (same) same.qty = Math.min(50, same.qty + 1);
    else cart.push({ item_id: item.id, name: item.name, qty: 1, extras, unit });
    $$('input:checked', el).forEach(c => c.checked = false);
    draw();
  });
  f.type.onchange = draw;
  f.onsubmit = async e => {
    e.preventDefault();
    const v = form(f);
    $('#send').disabled = true;
    const { data, error } = await db.rpc('place_order', {
      p_business: biz.id, p_type: v.type, p_name: v.name, p_phone: v.phone || '', p_address: v.address || '',
      p_table: table, p_notes: v.notes, p_lines: cart.map(({ item_id, qty, extras }) => ({ item_id, qty, extras }))
    });
    if (error) { toast(nice(error)); $('#send').disabled = false; return; }
    location.href = '/order/' + data;
  };
  draw();
}

const STATUS = { new: 'Waiting for the restaurant to accept', accepted: 'Accepted, being prepared', ready: 'Ready', done: 'Completed', rejected: 'Sorry, the order was not accepted' };

export async function orderPage(token) {
  const o = await run(db.rpc('get_order', { p_token: token }));
  if (!o) return notFound('Order not found');
  accent(o.accent);
  app.innerHTML = `<main class="wrap narrow"><h1>${esc(o.business)}</h1><div class="card">
    <p class="muted">Order #${o.number}</p><h2>${STATUS[o.status]}</h2>
    ${o.eta && o.status === 'accepted' ? `<p>About ${o.eta} minutes.</p>` : ''}
    ${o.lines.map(l => `<div class="line"><span>${l.qty} × ${esc(l.name)} <span class="small muted">${esc(l.extras.join(', '))}</span></span><span>${money(l.unit_cents * l.qty)}</span></div>`).join('')}
    <p class="total">Total <b>${money(o.total_cents)}</b></p></div>
    <p class="muted">This page updates by itself. ${o.phone ? 'Questions? Call ' + esc(o.phone) : ''}</p>
    <p><a href="/restaurant/${esc(o.slug)}">Back to menu</a></p></main>`;
  if (!['done', 'rejected'].includes(o.status)) setTimeout(() => orderPage(token).catch(() => setTimeout(() => location.reload(), 15000)), 10000);
}
