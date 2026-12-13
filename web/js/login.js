(function () {
  'use strict';
  var D = window.Doogle, $ = D.$;
  var next = D.safeNext(new URLSearchParams(location.search).get('next'));

  function arrive(me) { window.location.href = next || 'find.html'; }

  // Already signed in? Skip the form.
  D.me().then(function (me) { if (me) arrive(me); }, function () {});

  $('f').addEventListener('submit', function (ev) {
    ev.preventDefault();
    D.say($('msg'), ''); D.show($('verifylink'), false);
    var email = $('e').value.trim(), password = $('p').value;
    if (!email || !password) { D.say($('msg'), 'Please enter your email and password.', 'err'); return; }
    D.busy($('go'), true, 'Logging in…');
    D.api('POST', '/auth/login', { email: email, password: password }).then(function () {
      D.forgetMe();
      return D.me();
    }).then(arrive).catch(function (e) {
      D.busy($('go'), false);
      $('p').value = '';
      if (e.status === 403 && /verify/i.test(e.message)) D.show($('verifylink'), true);
      D.say($('msg'), e.status === 400 ? 'Please enter a valid email address and password.' : e.message, 'err');
    });
  });
})();
