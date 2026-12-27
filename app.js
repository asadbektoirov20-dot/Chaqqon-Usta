'use strict';

const idb = (mode, fn) => new Promise((res, rej) => {
    const o = indexedDB.open('ustatop', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('s');
    o.onerror = () => rej(o.error);
    o.onsuccess = () => {
        const t = o.result.transaction('s', mode), r = fn(t.objectStore('s'));
        t.oncomplete = () => res(r.result); t.onabort = () => rej(t.error);
    };
});
const names = ['Elektrik', 'Santexnik', 'Mebel ustasi', 'Mebel yig‘uvchi', 'Konditsioner ustasi', 'Maishiy texnika ustasi', 'Qurilish ustasi', 'Bo‘yoqchi', 'Payvandchi'];
async function published() {
    const r = await fetch('/data.json', { cache: 'no-store' });
    if (r.status === 404) return { categories: names.map((name, i) => ({ id: i + 1, name })), masters: [] };
    if (!r.ok) throw new Error('Ma’lumot yuklanmadi');
    return r.json();
}
const draft = async () => (await idb('readonly', (s) => s.get('db'))) ?? published();

const image = (file) => new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
        const k = Math.min(1, 900 / Math.max(img.width, img.height));
        const c = Object.assign(document.createElement('canvas'), { width: img.width * k, height: img.height * k });
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => rej(new Error('Rasm o‘qilmadi'));
    img.src = url;
});
const hash = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].join('.');
const fail = (m) => { throw new Error(m); };

async function download() {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(await draft())], { type: 'application/json' })), download: 'data.json' });
    a.click();
}

async function api(url, method = 'GET', body) {
    const [path, query] = url.split('?');
    const parts = path.split('/').slice(1), admin = parts[0] === 'admin';
    const [a, id, sub] = admin ? parts.slice(1) : parts;
    const user = JSON.parse(localStorage.getItem('admin') || 'null');
    if (a === 'login') {
        if (body.password.length < 8) fail('Parol kamida 8 belgi bo‘lsin');
        const next = { login: body.login, hash: await hash(body.password) };
        if (!user) localStorage.setItem('admin', JSON.stringify(next));
        else if (user.login !== next.login || user.hash !== next.hash) fail('Login yoki parol noto‘g‘ri');
        return sessionStorage.setItem('in', '1');
    }
    if (a === 'logout') return sessionStorage.removeItem('in');
    if (admin && !(user && sessionStorage.getItem('in'))) fail('Avtorizatsiya kerak');
    if (a === 'me') return { login: user.login };
    if (a === 'settings') {
        if ((await hash(body.currentPassword)) !== user.hash) fail('Joriy parol noto‘g‘ri');
        return localStorage.setItem('admin', JSON.stringify({ login: body.login, hash: body.newPassword ? await hash(body.newPassword) : user.hash }));
    }
    const db = await draft();
    const full = (m) => ({ ...m, category: db.categories.find((c) => c.id === m.category_id)?.name });
    const all = db.masters.map(full).reverse(), shown = all.filter((m) => !m.hidden);
    const save = () => idb('readwrite', (s) => s.put(db, 'db'));
    const next = (list) => Math.max(0, ...list.map((x) => x.id)) + 1;
    if (method === 'GET') {
        if (a === 'categories') return db.categories;
        if (a === 'stats') return { total: all.length, active: shown.length, categories: db.categories.length, recent: all.slice(0, 5) };
        if (admin) return all;
        if (id) return shown.find((m) => m.id === +id) ?? fail('Usta topilmadi');
        const p = new URLSearchParams(query), low = (s) => String(s ?? '').toLowerCase().replace(/['‘’ʻʼ`]/g, '').trim();
        let r = shown.filter((m) => low(m.full_name + ' ' + m.category).includes(low(p.get('q'))) &&
            (!p.get('category') || m.category_id === +p.get('category')) && (!p.get('region') || m.region === p.get('region')) &&
            (!p.get('district') || low(m.district).includes(low(p.get('district')))));
        if (p.get('sort') === 'popular') r = [...r].sort((x, y) => y.experience - x.experience);
        if (p.get('sort') === 'top') r = r.filter((m) => m.rating > 0).sort((x, y) => y.rating - x.rating || y.experience - x.experience).slice(0, 6);
        const from = ((+p.get('page') || 1) - 1) * 12;
        return r.slice(from, from + 12);
    }
    if (a === 'categories') {
        if (method === 'DELETE') {
            if (db.masters.some((m) => m.category_id === +id)) fail('Bu kategoriyada ustalar bor');
            db.categories = db.categories.filter((c) => c.id !== +id);
        } else if (method === 'PUT') db.categories.find((c) => c.id === +id).name = body.name;
        else db.categories.push({ id: next(db.categories), name: body.name });
        return save();
    }
    if (a === 'works') {
        for (const m of db.masters) m.works = m.works.filter((w) => w.id !== +id);
        return save();
    }
    if (method === 'DELETE') db.masters = db.masters.filter((m) => m.id !== +id);
    else if (sub === 'visibility') db.masters.find((m) => m.id === +id).hidden = body.hidden;
    else {
        let m = db.masters.find((x) => x.id === +id);
        if (!m) db.masters.push(m = { id: next(db.masters), works: [], hidden: false, avatar: null });
        for (const k of ['full_name', 'phone', 'region', 'district', 'about']) m[k] = body.get(k).trim();
        const service = body.get('category_name').trim();
        if (!service) fail('Xizmat turini yozing');
        let cat = db.categories.find((c) => c.name.toLowerCase() === service.toLowerCase());
        if (!cat) db.categories.push(cat = { id: next(db.categories), name: service });
        m.category_id = cat.id;
        m.rating = Math.min(5, Math.max(0, +body.get('rating') || 0)); m.experience = +body.get('experience');
        m.telegram = body.get('telegram').trim().replace(/^@/, '').replace(/[^\w]/g, '') || null;
        if (body.get('avatar').size) m.avatar = await image(body.get('avatar'));
        let wid = next(db.masters.flatMap((x) => x.works));
        for (const f of body.getAll('works').filter((f) => f.size).slice(0, 10)) m.works.push({ id: wid++, url: await image(f) });
    }
    return save();
}
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
let filter = { q: '', category: '', region: '', district: '', page: 1 }, tab = 'dashboard', angle = 0, drag = null, moved = 0, hover = false;

const run = async (fn) => { try { await fn(); } catch (e) { alert(e.message); } };
const clone = (id) => $('#' + id).content.firstElementChild.cloneNode(true);
const put = (el, key, value) => $$(`[data-f="${key}"]`, el).forEach((x) => { x.textContent = value ?? ''; });
const show = (id) => $$('.page').forEach((p) => { p.hidden = p.id !== id; });
const go = (id) => $('#' + id).scrollIntoView();

function photo(el, m) {
    const img = $('img.avatar', el), letter = $('div.avatar', el);
    img.hidden = !m.avatar; letter.hidden = !!m.avatar;
    if (m.avatar) { img.src = m.avatar; img.alt = m.full_name; } else letter.textContent = m.full_name[0];
}
function info(el, m) {
    for (const k of ['full_name', 'category', 'region', 'district', 'experience', 'phone', 'about']) put(el, k, m[k]);
    put(el, 'rating', m.rating > 0 ? '★ ' + m.rating.toFixed(1) : '');
    $$('[data-tel]', el).forEach((a) => { a.href = 'tel:' + m.phone; });
    photo(el, m);
}
function card(m) {
    const el = clone('t-card');
    info(el, m);
    $('.btn', el).href = '#/usta/' + m.id;
    return el;
}
function button(text, id, onClick) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, onclick: onClick });
    b.dataset.id = id;
    return b;
}

async function showList() {
    const list = await api('/masters?' + new URLSearchParams(filter));
    $('#list').replaceChildren(...list.map(card));
    $('#empty').hidden = list.length > 0;
    $('#prev').hidden = filter.page === 1;
    $('#next').hidden = list.length < 12;
}
function setFilter(key, value) { filter[key] = value; if (key !== 'page') filter.page = 1; run(showList); }
function resetFilter() {
    filter = { q: '', category: '', region: '', district: '', page: 1 };
    $('#q').value = $('#region').value = $('#district').value = '';
    run(home);
}
async function home() {
    show('page-home');
    const cats = await api('/categories'), top = await api('/masters?sort=top');
    $('#ring').replaceChildren(...cats.map((c, i) => {
        const b = button(c.name, c.id, () => {
            if (moved >= 6) return;
            setFilter('category', filter.category == c.id ? '' : String(c.id));
            $$('#ring button').forEach((x) => x.classList.toggle('on', x.dataset.id === filter.category));
            go('ustalar');
        });
        b.style.transform = `rotateY(${i * 360 / cats.length}deg) translateZ(var(--r))`;
        b.classList.toggle('on', filter.category == c.id);
        return b;
    }));
    $('#top').hidden = !top.length;
    $('#top .grid').replaceChildren(...top.map(card));
    await showList();
}
async function profile(id) {
    show('page-profile');
    $('#profile').hidden = true;
    const m = await api('/masters/' + id), el = $('#profile');
    info(el, m);
    $('#telegram').hidden = !m.telegram;
    $('#telegram').href = 'https://t.me/' + m.telegram;
    $('#works').replaceChildren(...m.works.map((w) => Object.assign(new Image(), { src: w.url, className: 'work', alt: 'Bajarilgan ish' })));
    el.hidden = false;
}

async function admin() {
    let me;
    try { me = await api('/admin/me'); } catch { show('page-login'); return; }
    show('page-admin');
    $$('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $$('.tab').forEach((s) => { s.hidden = s.id !== 'tab-' + tab; });
    const stats = await api('/admin/stats'), all = await api('/admin/masters'), cats = await api('/categories');
    for (const k of ['total', 'active', 'categories']) put($('#tab-dashboard'), k, stats[k]);
    $('#bars').replaceChildren(...cats.map((c) => {
        const el = clone('t-bar'), n = all.filter((m) => m.category_id === c.id).length;
        put(el, 'name', c.name); put(el, 'count', n);
        $('i', el).style.width = `${n / (all.length || 1) * 50}%`;
        return el;
    }));
    $('#recent').replaceChildren(...stats.recent.map((m) => Object.assign(document.createElement('p'), { textContent: `${m.full_name}, ${m.category}` })));
    $('#masters').replaceChildren(...all.map(row));
    searchRows();
    $('#services').replaceChildren(...cats.map((c) => new Option(c.name)));
    $('#cats').replaceChildren(...cats.map((c) => {
        const f = clone('t-cat');
        f.elements.name.value = c.name;
        f.onsubmit = (e) => { e.preventDefault(); act('/admin/categories/' + c.id, 'PUT', { name: f.elements.name.value }); };
        $('[data-del]', f).onclick = () => confirm('Kategoriya o‘chirilsinmi?') && act('/admin/categories/' + c.id, 'DELETE');
        return f;
    }));
    $('#settings').elements.login.value = me.login;
}
const act = (url, method, body) => run(async () => { await api(url, method, body); await admin(); });

function row(m) {
    const el = clone('t-row');
    put(el, 'name', m.full_name);
    put(el, 'category', m.category + (m.hidden ? ' (yashirilgan)' : ''));
    $('[data-edit]', el).onclick = () => editMaster(m);
    $('[data-hide]', el).textContent = m.hidden ? 'Ko‘rsatish' : 'Yashirish';
    $('[data-hide]', el).onclick = () => act(`/admin/masters/${m.id}/visibility`, 'PATCH', { hidden: !m.hidden });
    $('[data-del]', el).onclick = () => confirm(m.full_name + ' o‘chirilsinmi?') && act('/admin/masters/' + m.id, 'DELETE');
    return el;
}
function searchRows() {
    const text = $('#find').value.toLowerCase();
    $$('#masters .item').forEach((r) => { r.hidden = !$('span', r).textContent.toLowerCase().includes(text); });
}
function editMaster(m) {
    const f = $('#master');
    f.reset();
    f.dataset.id = m.id ?? '';
    for (const k of ['full_name', 'phone', 'district', 'experience', 'rating', 'telegram', 'about']) f.elements[k].value = m[k] ?? '';
    f.elements.category_name.value = m.category ?? '';
    if (m.region) f.elements.region.value = m.region;
    $('#photos').replaceChildren(...(m.works ?? []).map((w) => {
        const box = document.createElement('span');
        box.append(Object.assign(new Image(), { src: w.url, className: 'thumb' }), button('O‘chirish', w.id, async () => {
            if (!confirm('Rasm o‘chirilsinmi?')) return;
            await run(async () => { await api('/admin/works/' + w.id, 'DELETE'); box.remove(); });
        }));
        return box;
    }));
    f.hidden = false; $('#master-list').hidden = true;
}
function closeForm() { $('#master').hidden = true; $('#master-list').hidden = false; run(admin); }
function openTab(name) { tab = name; closeForm(); }

function submit(form, fn) {
    $(form).addEventListener('submit', (e) => {
        e.preventDefault();
        const f = e.target, b = e.submitter;
        if (b) b.disabled = true;
        run(() => fn(f, new FormData(f))).finally(() => { if (b) b.disabled = false; });
    });
}
submit('#search', async () => go('ustalar'));
submit('#login', async (f, fd) => { await api('/admin/login', 'POST', Object.fromEntries(fd)); f.reset(); await admin(); });
submit('#master', async (f, fd) => { const id = f.dataset.id; await api('/admin/masters' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', fd); closeForm(); });
submit('#new-cat', async (f, fd) => { await api('/admin/categories', 'POST', Object.fromEntries(fd)); f.reset(); await admin(); });
submit('#settings', async (f, fd) => { await api('/admin/settings', 'PUT', Object.fromEntries(fd)); f.reset(); await admin(); alert('Saqlandi'); });
const logout = () => run(async () => { await api('/admin/logout', 'POST'); await admin(); });

function render() {
    const [, page, id] = location.hash.split('/');
    scrollTo(0, 0);
    run(() => (page === 'admin' ? admin() : page === 'usta' ? profile(id) : home()));
}
function spin() {
    if (!hover && drag === null && !matchMedia('(prefers-reduced-motion: reduce)').matches) angle += 0.12;
    $('#ring').style.transform = `translateZ(calc(var(--r) * -1)) rotateX(-6deg) rotateY(${angle}deg)`;
    requestAnimationFrame(spin);
}
addEventListener('pointerdown', (e) => { if (e.target.closest('.stage')) { drag = e.clientX; moved = 0; } });
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointercancel', () => { drag = null; });
addEventListener('pointermove', (e) => {
    hover = !!e.target.closest?.('.stage');
    if (drag !== null) { angle += (e.clientX - drag) * 0.35; moved += Math.abs(e.clientX - drag); drag = e.clientX; }
});
addEventListener('hashchange', render);
spin();
render();
