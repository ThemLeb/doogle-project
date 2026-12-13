(function () {
  'use strict';
  var D = window.Doogle, $ = D.$, el = D.el;
  var LIMIT = 12, FIRST_CATS = 9;
  var state = { category: '', province: '', q: '', page: 1, coords: null, matches: {}, showAllCats: false, categories: [], loading: false };

  /* ---------- state <-> address bar (so a search can be shared or bookmarked) ---------- */
  function readUrl() {
    var u = new URLSearchParams(location.search);
    var c = u.get('category'), p = u.get('province');
    state.category = /^\d{1,4}$/.test(c || '') ? c : '';
    state.province = /^[1-9]$/.test(p || '') ? p : '';
    state.q = (u.get('q') || '').slice(0, 80);
  }
  function writeUrl() {
    var u = new URLSearchParams();
    if (state.q) u.set('q', state.q);
    if (state.category) u.set('category', state.category);
    if (state.province) u.set('province', state.province);
    var s = u.toString();
    history.replaceState(null, '', s ? '?' + s : location.pathname);
  }

  /* ---------- category chips ---------- */
  function renderCats() {
    var box = $('cats'); box.textContent = '';
    var list = state.showAllCats ? state.categories : state.categories.slice(0, FIRST_CATS);
    list.forEach(function (c) {
      var b = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(String(c.id) === state.category) }, c.name);
      b.addEventListener('click', function () { state.category = String(c.id) === state.category ? '' : String(c.id); renderCats(); search(); });
      box.appendChild(b);
    });
    if (state.categories.length > FIRST_CATS) {
      var m = el('button', { type: 'button', class: 'chip' }, state.showAllCats ? 'Fewer categories' : 'More categories');
      m.addEventListener('click', function () { state.showAllCats = !state.showAllCats; renderCats(); });
      box.appendChild(m);
    }
  }

  /* Adds the match ring to a card's action row when this signed-in seeker has a score for that job. */
  function addScore(act) {
    var m = state.matches[act.getAttribute('data-job')];
    if (m == null || act.querySelector('.rg')) return;
    var pct = Math.round(Number(m.score));
    var ring = el('div', { class: 'rg sm', role: 'img', 'aria-label': 'Match score ' + pct + ' percent' }, el('span', { text: pct + '%' }));
    ring.style.setProperty('--p', String(pct));
    act.insertBefore(ring, act.firstChild);
  }
  function applyScores() { Array.prototype.forEach.call(document.querySelectorAll('.act[data-job]'), addScore); }

  /* ---------- one result card ---------- */
  function card(j) {
    var verified = j.posterIdentityVerified ? 'Identity verified' : j.posterBasicVerified ? 'Email and mobile verified' : null;
    var skills = (j.requiredSkills || []).slice(0, 4).join(', ');
    var where = [j.areaLabel, j.province].filter(Boolean).join(', ');
    var c = el('article', { class: 'card jobcard' },
      el('div', { class: 'row1' }, el('span', { class: 'tag' }, j.categoryName || 'Other'), verified ? el('span', { class: 'tag ok' }, verified) : null),
      el('h3', { text: j.title }),
      el('div', { class: 'mut' }, where + (j.publishedAt ? ' · Posted ' + D.date(j.publishedAt) : '')),
      el('div', { class: 'price' }, D.priceText(j) + ' ', el('small', { text: '· ' + D.payLabel(j.paymentStructure) })),
      (skills || j.applicationDeadline) ? el('div', { class: 'meta' }, skills ? 'Skills: ' + skills : null, skills && j.applicationDeadline ? el('br') : null, j.applicationDeadline ? 'Apply by ' + D.date(j.applicationDeadline) : null) : null
    );
    var act = el('div', { class: 'act', 'data-job': j.id });
    act.appendChild(el('a', { class: 'btn bp', href: 'job.html?id=' + encodeURIComponent(j.id) }, 'View and apply'));
    c.appendChild(act);
    addScore(act);
    return c;
  }

  /* ---------- searching ---------- */
  function params(page) {
    var u = new URLSearchParams();
    if (state.q) u.set('q', state.q);
    if (state.category) u.set('category', state.category);
    if (state.province) u.set('province', state.province);
    if (state.coords) { u.set('lat', String(state.coords.lat)); u.set('lng', String(state.coords.lng)); u.set('radiusKm', $('dist').value); }
    u.set('page', String(page)); u.set('limit', String(LIMIT));
    return u.toString();
  }
  function skeletons() { var l = $('list'); l.textContent = ''; for (var i = 0; i < 3; i++) l.appendChild(el('div', { class: 'skeleton' })); }

  function load(page, append) {
    if (state.loading) return;
    state.loading = true; D.say($('err'), '');
    if (!append) { skeletons(); $('status').textContent = 'Searching…'; D.show($('more'), false); }
    else D.busy($('more'), true, 'Loading…');
    D.api('GET', '/jobs?' + params(page)).then(function (r) {
      var rows = (r && r.results) || [];
      if (!append) $('list').textContent = '';
      rows.forEach(function (j) { $('list').appendChild(card(j)); });
      state.page = page;
      var shown = $('list').children.length;
      $('status').textContent = shown === 0 ? 'No opportunities match your search. Try fewer filters or a wider area.' : 'Showing ' + shown + (shown === 1 ? ' opportunity' : ' opportunities') + '.';
      D.show($('more'), rows.length === LIMIT);
    }).catch(function (e) {
      if (!append) { $('list').textContent = ''; $('status').textContent = ''; }
      D.say($('err'), e.status === 400 ? 'Those search details are not valid. Please adjust them and try again.' : e.message, 'err');
    }).then(function () { state.loading = false; D.busy($('more'), false); });
  }
  function search() { state.q = $('k').value.trim(); state.province = $('pv').value; writeUrl(); load(1, false); }

  $('sf').addEventListener('submit', function (ev) { ev.preventDefault(); search(); });
  $('pv').addEventListener('change', search);
  $('dist').addEventListener('change', search);
  $('more').addEventListener('click', function () { load(state.page + 1, true); });
  $('reset').addEventListener('click', function () {
    state.q = ''; state.category = ''; state.province = ''; state.coords = null;
    $('k').value = ''; $('pv').value = ''; $('dist').disabled = true; $('loc').textContent = 'Use my location'; $('loc').disabled = !D.canLocate();
    $('loc-h').textContent = D.canLocate() ? 'Turn on your location to filter by distance.' : 'Distance filtering needs a secure (https) connection.';
    renderCats(); writeUrl(); load(1, false);
  });

  /* ---------- location ---------- */
  if (!D.canLocate()) { $('loc').disabled = true; $('loc-h').textContent = 'Distance filtering needs a secure (https) connection, so it is off here.'; }
  $('loc').addEventListener('click', function () {
    D.busy($('loc'), true, 'Finding you…');
    D.locate().then(function (c) {
      if (!D.inSouthAfrica(c)) throw new Error('That location is outside South Africa, so it was not used.');
      state.coords = c; $('dist').disabled = false; $('loc').dataset.label = 'Location on ✓'; $('loc-h').textContent = 'Showing opportunities within the distance you choose.';
      D.busy($('loc'), false); $('loc').disabled = true; search();
    }).catch(function (e) { D.busy($('loc'), false); $('loc-h').textContent = e.message; });
  });

  /* ---------- start ---------- */
  readUrl();
  $('k').value = state.q;
  D.reference().then(function (ref) {
    D.fillProvinces($('pv'), ref, 'All of South Africa'); $('pv').value = state.province;
    state.categories = ref.categories; renderCats();
  }, function (e) { D.say($('err'), e.message, 'err'); });

  // Signed-in job seekers also see their match score on each card.
  D.me().then(function (me) {
    if (!me) return;
    $('sub').textContent = me.accountType === 'job_seeker' ? 'Your match scores are shown on each opportunity.' : 'Free to browse.';
    if (me.accountType !== 'job_seeker') return;
    return D.api('GET', '/me/matches').then(function (rows) {
      (rows || []).forEach(function (m) { state.matches[m.jobId] = m; });
      applyScores(); // cards may already be on screen
    });
  }).catch(function () { /* match scores are a bonus; ignore failures */ });

  load(1, false);
})();
