(function () {
  'use strict';
  var D = window.Doogle, $ = D.$, el = D.el;
  var id = new URLSearchParams(location.search).get('id');

  function fact(label, value, extra) {
    return el('div', null, el('div', { class: 'lab' }, label), el('b', { text: value }), extra ? el('span', { class: 'mut', text: ' ' + extra }) : null);
  }

  function render(j) {
    document.title = 'Doogle – ' + j.title;
    $('badges').appendChild(el('span', { class: 'tag' }, j.category_name || 'Other'));
    if (j.poster_identity_verified) $('badges').appendChild(el('span', { class: 'tag ok' }, 'Identity verified'));
    else if (j.poster_basic_verified) $('badges').appendChild(el('span', { class: 'tag ok' }, 'Email and mobile verified'));
    $('title').textContent = j.title;
    $('where').textContent = [[j.area_label, j.province].filter(Boolean).join(', '), 'approximate area', j.published_at ? 'Posted ' + D.date(j.published_at) : '', j.application_deadline ? 'Apply by ' + D.date(j.application_deadline) : ''].filter(Boolean).join(' · ');

    var f = $('facts');
    f.appendChild(fact('Pay', D.priceText(j), j.payment_structure === 'volunteer' ? '' : D.payLabel(j.payment_structure)));
    if (j.est_duration_hours != null) { var h = Number(j.est_duration_hours); f.appendChild(fact('Duration', h + (h === 1 ? ' hour' : ' hours'))); }
    if (j.start_date) f.appendChild(fact('Start', D.date(j.start_date)));
    f.appendChild(fact('Workers', String(j.workers_needed || 1)));

    $('desc').textContent = j.description;
    var tags = (j.required_skills || []).map(function (s) { return el('span', { class: 'tag', text: s }); });
    var yrs = Number(j.required_experience_years);
    if (yrs > 0) tags.push(el('span', { class: 'tag', text: yrs + (yrs === 1 ? ' year' : ' years') + ' experience' }));
    tags.forEach(function (t) { $('skills').appendChild(t); });
    D.show($('skillsbox'), tags.length > 0);

    // The public listing deliberately holds no poster name or contact details.
    $('poster').appendChild(el('span', { class: 'tag' }, j.poster_is_organisation ? 'Organisation' : 'Individual'));
    if (j.poster_basic_verified) $('poster').appendChild(el('span', { class: 'tag ok' }, 'Email and mobile verified'));
    if (j.poster_identity_verified) $('poster').appendChild(el('span', { class: 'tag ok' }, 'Identity verified'));

    D.show($('state'), false); D.show($('detail'), true);
  }

  /* ---------- the apply card depends on who is looking ---------- */
  function applyCard(me) {
    var out = $('apply-out');
    var here = 'job.html?id=' + encodeURIComponent(id);
    if (!me) {
      out.textContent = '';
      out.appendChild(el('p', { class: 'mut', style: 'margin-top:0' }, 'Log in to see your match and apply. It is free.'));
      out.appendChild(el('a', { class: 'btn bp block', href: 'login.html?next=' + encodeURIComponent(here) }, 'Log in to apply'));
      out.appendChild(el('a', { class: 'btn bs block', href: 'register.html', style: 'margin-top:10px' }, 'Join free'));
      D.show(out, true); return;
    }
    if (me.accountType !== 'job_seeker') {
      out.textContent = '';
      out.appendChild(el('p', { class: 'mut', style: 'margin:0' }, 'Only job seeker accounts can apply for jobs.'));
      D.show(out, true); return;
    }
    D.show($('apply-form'), true);
    D.api('GET', '/me/matches').then(function (rows) {
      var m = (rows || []).filter(function (r) { return r.jobId === id; })[0];
      if (!m) return;
      var pct = Math.round(Number(m.score));
      $('ring').style.setProperty('--p', String(pct)); $('ringtxt').textContent = pct + '%';
      (m.reasons || []).forEach(function (r) { $('reasons').appendChild(el('li', { text: r })); });
      D.show($('matchbox'), true);
    }).catch(function () { /* the score is a bonus */ });
  }

  function submit() {
    var btn = $('apply'); D.say($('apply-msg'), '');
    var intro = $('intro').value.trim();
    D.busy(btn, true, 'Sending…');
    D.api('POST', '/jobs/' + encodeURIComponent(id) + '/apply', intro ? { intro: intro } : {}).then(function () {
      D.show($('apply-form'), false);
      var out = $('apply-out'); out.textContent = '';
      out.appendChild(el('div', { class: 'safebox' }, 'Your application has been sent. The poster will see it and may contact you through Doogle messages.'));
      D.show(out, true);
    }).catch(function (e) {
      D.busy(btn, false);
      var msg = e.message;
      if (e.status === 409) msg = 'You have already applied for this job.';
      else if (e.status === 401) msg = 'Your session has ended. Please log in again.';
      D.say($('apply-msg'), msg, 'err');
    });
  }
  $('apply').addEventListener('click', submit);

  /* ---------- start ---------- */
  function fail(text) { $('state').textContent = text; }
  if (!D.isUuid(id)) { fail('That job link does not look right. Go back to the results and pick a job.'); return; }
  D.api('GET', '/jobs/' + encodeURIComponent(id)).then(function (j) {
    render(j);
    return D.me().then(applyCard, function () { applyCard(null); });
  }).catch(function (e) {
    fail(e.status === 404 ? 'This job is no longer available. It may have been filled or removed.' : e.message);
  });
})();
