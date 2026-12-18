// Sign-in helper. Claude Code in the guest asks $BROWSER to open its sign-in
// link; /lilliput-open passes it here as OSC 7777. The page binds the link's
// redirect port on 127.0.0.1 and offers to open the link in an ordinary tab, so
// the provider's redirect lands in the guest. Nothing here reads codes or
// tokens: the redirect is copied byte for byte to the agent, which checks it.
const params = new URLSearchParams(location.search);
const cmd = params.get('cmd') || '';
if (/^\/lilliput-helper\b/.test(cmd)) {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:50;background:#1d2040;color:#e8eaff;border:1px solid #4285f4;border-radius:16px;padding:22px 30px;font:16px system-ui;text-align:center;box-shadow:0 12px 48px rgba(0,0,0,.55)';
  const status = document.createElement('div'); bar.hidden = true; // nothing to show until the agent asks for a sign-in
  const btn = document.createElement('button'); btn.textContent = 'Open sign-in page'; btn.hidden = true;
  btn.style.cssText = 'margin-top:14px;background:#4285f4;color:#fff;border:0;border-radius:10px;padding:12px 22px;font:600 16px system-ui;cursor:pointer';
  bar.append(status, btn); document.body.append(bar);

  const text = () => { // terminal text with wrapped rows joined
    if (!window.xterm) return '';
    const b = xterm.buffer.active; let out = '';
    for (let i = 0; i < b.length; i++) { const l = b.getLine(i); out += (l.isWrapped ? '' : '\n') + l.translateToString(true); }
    return out;
  };
  window.__oauth = { url: null, ports: [] };
  let hooked = false;
  const tick = async () => {
    if (window.__oauth.done) return;
    if (window.__oauth.url && /Login successful/.test(text())) {
      window.__oauth.done = true; btn.hidden = true; bar.hidden = false;
      status.textContent = '✅ Signed in';
      setTimeout(() => { bar.hidden = true; }, 8000);
      return;
    }
    if (window.xterm && !hooked) { hooked = true; xterm.options.linkHandler = { activate: follow }; xterm.parser.registerOscHandler(7777, (link) => { offer(link); return true; }); }
  };
  // The agent asked its browser to open this link. It redirects to
  // http://localhost:<port>/callback, the agent's own listener in the guest.
  const offer = async (link) => {
    let port = 0;
    try {
      const u = new URL(link), r = new URL(u.searchParams.get('redirect_uri'));
      if (u.protocol === 'https:' && /^(claude\.com|claude\.ai|platform\.claude\.com)$/.test(u.hostname) && /^(localhost|127\.0\.0\.1)$/.test(r.hostname)) port = +r.port;
    } catch (e) {}
    if (!port) { console.warn('[oauth] ignored a link that is not a Claude sign-in with a loopback redirect'); return; }
    bar.hidden = false; status.textContent = '🔐 Preparing secure sign-in…';
    if (!await Stack.Direct.listen(port)) { status.textContent = '⚠️ Could not listen on port ' + port; return; }
    window.__oauth.url = link; window.__oauth.ports.push(port);
    btn.hidden = false; // only now: a redirect before this would be lost
    status.textContent = '🔐 Claude Code wants you to sign in';
  };
  const signIn = () => {
    if (!window.__oauth.url) return;
    status.textContent = '🔐 Finish signing in in the new tab. It comes back here by itself.'; btn.textContent = 'Open it again';
    window.open(window.__oauth.url, '_blank', 'noopener');
  };
  // Links clicked in the terminal. The sign-in link the agent prints ends on a
  // page with a code to paste by hand; open the link it gave its browser instead.
  const follow = (_, link) => {
    if (/\/oauth\/authorize\?/.test(link)) signIn();
    else if (/^https:\/\//.test(link)) window.open(link, '_blank', 'noopener');
  };
  btn.addEventListener('click', signIn);
  setInterval(tick, 500);
}
