(function () {
  'use strict';
  var D = window.Doogle, $ = D.$;
  var accountType = 'job_seeker', coords = null, verifiedNow = { email: false, mobile: false };

  /* ---------- who is joining ---------- */
  function setType(t) {
    accountType = t;
    $('t-seeker').setAttribute('aria-pressed', String(t === 'job_seeker'));
    $('t-poster').setAttribute('aria-pressed', String(t === 'job_poster'));
    D.show($('kindrow'), t === 'job_poster');
    D.show($('locrow'), t === 'job_seeker');
  }
  $('t-seeker').addEventListener('click', function () { setType('job_seeker'); });
  $('t-poster').addEventListener('click', function () { setType('job_poster'); });
  setType(new URLSearchParams(location.search).get('type') === 'poster' ? 'job_poster' : 'job_seeker');

  /* ---------- provinces ---------- */
  D.reference().then(function (ref) { D.fillProvinces($('pv'), ref, 'Choose your province'); },
    function (e) { D.fillProvinces($('pv'), { provinces: [] }, 'Could not load provinces'); D.say($('formerr'), e.message, 'err'); });

  /* ---------- optional location ---------- */
  if (!D.canLocate()) {
    $('loc').disabled = true;
    $('loc-h').textContent = 'Location sharing is not available on this connection (it needs https). Distance matching will be off until you add a location.';
  }
  $('loc').addEventListener('click', function () {
    D.busy($('loc'), true, 'Finding you…');
    D.locate().then(function (c) {
      if (!D.inSouthAfrica(c)) throw new Error('That location is outside South Africa, so it was not used.');
      coords = c; $('loc').textContent = 'Location added ✓'; $('loc').dataset.label = 'Location added ✓'; $('loc-h').textContent = 'Only an approximate area is ever shown to other people.';
    }).catch(function (e) { coords = null; $('loc-h').textContent = e.message; }).then(function () { $('loc').disabled = !!coords; if (!coords) D.busy($('loc'), false); });
  });

  /* ---------- password strength (same rules as the server) ---------- */
  function pwRules(p) { return [p.length >= 10 && p.length <= 128, /[a-z]/.test(p), /[A-Z]/.test(p), /[0-9]/.test(p)]; }
  $('p').addEventListener('input', function () {
    var met = pwRules($('p').value).filter(Boolean).length;
    $('strength').style.setProperty('--w', (met * 25) + '%');
  });

  /* ---------- validation ---------- */
  function normaliseMobile(s) { s = s.replace(/[\s-]/g, ''); return /^0\d{9}$/.test(s) ? '+27' + s.slice(1) : s; }
  function problem(id, msg) { $(id + '-e').textContent = msg || ''; var i = $(id); if (i && i.setAttribute) { if (msg) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); } return !!msg; }
  function validate() {
    var bad = false, v;
    v = $('n').value.trim(); bad = problem('n', v.length < 2 ? 'Please enter your full name.' : '') || bad;
    v = $('e').value.trim(); bad = problem('e', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'Please enter a valid email address.') || bad;
    v = normaliseMobile($('m').value); bad = problem('m', /^\+[0-9]{9,15}$/.test(v) ? '' : 'Please enter a valid mobile number, for example 082 123 4567.') || bad;
    bad = problem('pv', $('pv').value ? '' : 'Please choose your province.') || bad;
    bad = problem('p', pwRules($('p').value).every(Boolean) ? '' : 'Your password needs 10 or more characters with a capital letter, a small letter and a number.') || bad;
    bad = problem('adult', $('adult').checked ? '' : 'You must be 18 or older to use Doogle.') || bad;
    bad = problem('terms', $('terms').checked ? '' : 'Please accept the Terms and Privacy Policy to continue.') || bad;
    return !bad;
  }

  /* ---------- submit ---------- */
  var FIELD_IDS = { fullName: 'n', email: 'e', mobile: 'm', provinceId: 'pv', password: 'p' };
  $('f').addEventListener('submit', function (ev) {
    ev.preventDefault();
    D.say($('formerr'), '');
    if (!validate()) { D.say($('formerr'), 'Please check the highlighted fields.', 'err'); return; }
    var body = {
      fullName: $('n').value.trim(), email: $('e').value.trim(), mobile: normaliseMobile($('m').value), password: $('p').value,
      accountType: accountType, provinceId: Number($('pv').value), adultConfirmed: true, acceptTerms: true, acceptPrivacy: true, marketingConsent: $('mkt').checked
    };
    if (accountType === 'job_poster') body.posterKind = $('kind').value;
    if (accountType === 'job_seeker' && coords) { body.lat = coords.lat; body.lng = coords.lng; }
    D.busy($('go'), true, 'Creating your account…');
    D.api('POST', '/auth/register', body).then(function (r) {
      $('ve').value = body.email;
      showVerify(r && r.deliveryFailed ? 'We could not send one or both codes. Use "Send a new code" below.' : '', r && r.deliveryFailed ? 'warn' : null);
    }).catch(function (e) {
      D.busy($('go'), false);
      if (e.status === 400) {
        var p = D.fieldProblems(e);
        Object.keys(p).forEach(function (k) { if (FIELD_IDS[k]) problem(FIELD_IDS[k], p[k]); });
        D.say($('formerr'), 'Please check the highlighted fields.', 'err');
      } else if (e.status === 409) {
        D.say($('formerr'), e.message + '. If you already have an account, log in instead.', 'err');
      } else D.say($('formerr'), e.message, 'err');
    });
  });

  /* ---------- verification ---------- */
  function showVerify(msg, kind) {
    D.show($('signup'), false); D.show($('verify'), true); D.show($('done'), false);
    D.say($('vmsg'), msg, kind);
    $('vc-email').focus();
  }
  function verify(channel) {
    var code = $('vc-' + channel).value.trim(), email = $('ve').value.trim();
    if (!email) { D.say($('vmsg'), 'Please enter the email address you registered with.', 'err'); return; }
    if (!/^\d{6}$/.test(code)) { D.say($('vmsg'), 'Codes are 6 digits.', 'err'); return; }
    D.say($('vmsg'), '');
    var btn = $('vb-' + channel); D.busy(btn, true, 'Checking…');
    D.api('POST', '/auth/verify', { email: email, channel: channel, code: code }).then(function (r) {
      verifiedNow[channel] = true;
      $('vs-' + channel).textContent = 'Verified ✓';
      $('vc-' + channel).disabled = true; $('vr-' + channel).hidden = true; btn.textContent = 'Verified ✓'; btn.dataset.label = 'Verified ✓'; btn.disabled = true;
      if (r && r.accountActive) { D.show($('verify'), false); D.show($('done'), true); }
      else D.say($('vmsg'), (channel === 'email' ? 'Email' : 'Mobile') + ' verified. Now enter the ' + (channel === 'email' ? 'mobile' : 'email') + ' code.', 'ok');
    }).catch(function (e) { D.busy(btn, false); D.say($('vmsg'), e.message, 'err'); });
  }
  function resend(channel) {
    var email = $('ve').value.trim();
    if (!email) { D.say($('vmsg'), 'Please enter the email address you registered with.', 'err'); return; }
    var b = $('vr-' + channel); b.disabled = true;
    D.api('POST', '/auth/resend', { email: email, channel: channel }).then(function (r) {
      D.say($('vmsg'), (r && r.message) || 'If an unverified account exists, a new code has been sent.', 'ok');
    }).catch(function (e) { D.say($('vmsg'), e.message, 'err'); }).then(function () { setTimeout(function () { b.disabled = false; }, 60000); });
  }
  ['email', 'mobile'].forEach(function (ch) {
    $('vb-' + ch).addEventListener('click', function () { verify(ch); });
    $('vr-' + ch).addEventListener('click', function () { resend(ch); });
    $('vc-' + ch).addEventListener('keydown', function (ev) { if (ev.key === 'Enter') verify(ch); });
  });

  if (location.hash === '#verify') showVerify('Enter your email address and the two codes we sent you.', 'ok');
})();
