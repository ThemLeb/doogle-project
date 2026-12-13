/* Shared helpers for every Doogle page. Classic script (no modules, no build step). Never uses innerHTML with data: all text goes in through textContent. */
(function () {
  'use strict';
  var D = (window.Doogle = {});

  /* ---------- API ---------- */
  function ApiError(status, message, details) {
    var e = new Error(message); e.name = 'ApiError'; e.status = status; e.details = details || null; return e;
  }
  D.api = function (method, path, body) {
    var opts = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (_) { data = null; } }
        if (res.ok) return data;
        var msg = (data && data.error) || 'Something went wrong. Please try again.';
        if (res.status === 403 && msg === 'Origin not allowed') msg = 'This web address is not the one the server expects (ALLOWED_ORIGIN in backend/.env must match the address bar exactly).';
        if (res.status === 429 && !(data && data.error)) msg = 'Too many requests. Please wait a few minutes and try again.';
        throw ApiError(res.status, msg, data && data.details);
      });
    }, function () {
      throw ApiError(0, 'Cannot reach Doogle. Check your connection and try again.');
    });
  };
  /* Turns a 400 "Invalid input" response into one readable sentence per problem field. */
  D.fieldProblems = function (err) {
    var out = {};
    if (err && err.details) err.details.forEach(function (d) { if (!out[d.field]) out[d.field] = d.message; });
    return out;
  };

  /* ---------- DOM ---------- */
  D.$ = function (id) { return document.getElementById(id); };
  D.el = function (tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v == null) return;
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return n;
  };
  D.show = function (node, on) { if (node) node.hidden = !on; };
  D.say = function (node, text, kind) { // kind: 'err' | 'ok' | undefined (clears)
    if (!node) return;
    node.textContent = text || '';
    node.hidden = !text;
    node.className = kind === 'err' ? 'errbox' : kind === 'ok' ? 'safebox' : kind === 'warn' ? 'warnbox' : '';
  };
  D.busy = function (btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; btn.textContent = label || 'Please wait…'; }
    else { btn.disabled = false; if (btn.dataset.label) btn.textContent = btn.dataset.label; }
  };

  /* ---------- formatting ---------- */
  var zar = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 });
  var PAY = { fixed: 'Fixed amount', hourly: 'Per hour', daily: 'Per day', negotiable: 'Negotiable', volunteer: 'Volunteer (unpaid)' };
  D.payLabel = function (p) { return PAY[p] || p; };
  /* node-pg returns numeric columns as strings, so everything numeric goes through Number(). */
  D.money = function (n) { var v = Number(n); return isFinite(v) ? zar.format(v) : ''; };
  D.priceText = function (j) {
    var p = j.paymentStructure || j.payment_structure, lo = j.budgetMin != null ? j.budgetMin : j.budget_min, hi = j.budgetMax != null ? j.budgetMax : j.budget_max;
    if (p === 'volunteer') return 'Unpaid';
    if (p === 'negotiable' && hi == null) return 'Negotiable';
    if (lo != null && hi != null && Number(lo) !== Number(hi)) return D.money(lo) + ' – ' + D.money(hi);
    return hi != null ? D.money(hi) : 'Negotiable';
  };
  D.date = function (iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  D.isUuid = function (s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s || ''); };
  /* Only same-site page names are accepted as a post-login destination (prevents open redirects). */
  D.safeNext = function (n) { return typeof n === 'string' && /^[a-z]+\.html(\?[A-Za-z0-9=&%_.-]*)?$/.test(n) ? n : null; };

  /* ---------- signed-in state and shared header ---------- */
  var mePromise = null;
  D.me = function () { // resolves to the /me object, or null when signed out
    if (!mePromise) mePromise = D.api('GET', '/me').catch(function (e) { if (e.status === 401) return null; throw e; });
    return mePromise;
  };
  D.forgetMe = function () { mePromise = null; };

  D.renderHeader = function () {
    var slot = D.$('acct'); if (!slot) return Promise.resolve(null);
    function loggedOut() {
      slot.textContent = '';
      slot.appendChild(D.el('a', { class: 'btn bs', href: 'login.html' }, 'Log in'));
      slot.appendChild(D.el('a', { class: 'btn bp', href: 'register.html' }, 'Join free'));
    }
    return D.me().then(function (me) {
      if (!me) { loggedOut(); return null; }
      slot.textContent = '';
      slot.appendChild(D.el('span', { class: 'mut' }, me.fullName || me.email));
      var out = D.el('button', { class: 'btn bs', type: 'button' }, 'Log out');
      out.addEventListener('click', function () {
        D.busy(out, true, 'Logging out…');
        D.api('POST', '/auth/logout').catch(function () {}).then(function () { D.forgetMe(); window.location.href = 'login.html'; });
      });
      slot.appendChild(out);
      return me;
    }, function () { loggedOut(); return null; });
  };

  /* ---------- reference lists (provinces, categories) ---------- */
  var refPromise = null;
  D.reference = function () { if (!refPromise) refPromise = D.api('GET', '/reference'); return refPromise; };
  D.fillProvinces = function (select, ref, placeholder) {
    select.textContent = '';
    select.appendChild(D.el('option', { value: '' }, placeholder));
    ref.provinces.forEach(function (p) { select.appendChild(D.el('option', { value: String(p.id) }, p.name)); });
  };

  /* ---------- browser location (only works on https or localhost) ---------- */
  D.canLocate = function () { return !!(navigator.geolocation && window.isSecureContext); };
  D.locate = function () {
    return new Promise(function (resolve, reject) {
      if (!D.canLocate()) return reject(new Error('Location is only available on a secure (https) connection.'));
      navigator.geolocation.getCurrentPosition(function (p) { resolve({ lat: p.coords.latitude, lng: p.coords.longitude }); },
        function () { reject(new Error('We could not get your location. You can still continue without it.')); }, { timeout: 10000, maximumAge: 300000 });
    });
  };
  /* The API only accepts coordinates inside South Africa's bounding box. */
  D.inSouthAfrica = function (c) { return c.lat >= -35 && c.lat <= -22 && c.lng >= 16 && c.lng <= 33; };

  document.addEventListener('DOMContentLoaded', function () { D.renderHeader(); });
})();
