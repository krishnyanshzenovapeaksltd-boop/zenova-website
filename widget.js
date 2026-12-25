(function () {
  if (window.__zenovaCareLoaded) return;
  window.__zenovaCareLoaded = true;

  var scriptEl = document.currentScript;
  var BRAND = (scriptEl && scriptEl.getAttribute('data-brand')) || 'zenova_peaks';
  var BOT = (scriptEl && scriptEl.getAttribute('data-bot')) || '';
  var API_BASE = 'https://www.krishnyanshzenovapeaks.com';
  try { if (scriptEl && scriptEl.src) API_BASE = new URL(scriptEl.src).origin; } catch (e) {}

  var ICON = {"whatsapp": "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z", "facebook": "M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z", "instagram": "M12 0C8.74 0 8.333.015 7.053.072 5.775.132 4.905.333 4.14.63c-.789.306-1.459.717-2.126 1.384S.935 3.35.63 4.14C.333 4.905.131 5.775.072 7.053.012 8.333 0 8.74 0 12s.015 3.667.072 4.947c.06 1.277.261 2.148.558 2.913.306.788.717 1.459 1.384 2.126.667.666 1.336 1.079 2.126 1.384.766.296 1.636.499 2.913.558C8.333 23.988 8.74 24 12 24s3.667-.015 4.947-.072c1.277-.06 2.148-.262 2.913-.558.788-.306 1.459-.718 2.126-1.384.666-.667 1.079-1.335 1.384-2.126.296-.765.499-1.636.558-2.913.06-1.28.072-1.687.072-4.947s-.015-3.667-.072-4.947c-.06-1.277-.262-2.149-.558-2.913-.306-.789-.718-1.459-1.384-2.126C21.319 1.347 20.651.935 19.86.63c-.765-.297-1.636-.499-2.913-.558C15.667.012 15.26 0 12 0zm0 2.16c3.203 0 3.585.016 4.85.071 1.17.055 1.805.249 2.227.415.562.217.96.477 1.382.896.419.42.679.819.896 1.381.164.422.36 1.057.413 2.227.057 1.266.07 1.646.07 4.85s-.015 3.585-.074 4.85c-.061 1.17-.256 1.805-.421 2.227-.224.562-.479.96-.899 1.382-.419.419-.824.679-1.38.896-.42.164-1.065.36-2.235.413-1.274.057-1.649.07-4.859.07-3.211 0-3.586-.015-4.859-.074-1.171-.061-1.816-.256-2.236-.421-.569-.224-.96-.479-1.379-.899-.421-.419-.69-.824-.9-1.38-.165-.42-.359-1.065-.42-2.235-.045-1.26-.061-1.649-.061-4.844 0-3.196.016-3.586.061-4.861.061-1.17.255-1.814.42-2.234.21-.57.479-.96.9-1.381.419-.419.81-.689 1.379-.898.42-.166 1.051-.361 2.221-.421 1.275-.045 1.65-.06 4.859-.06l.045.03zm0 3.678c-3.405 0-6.162 2.76-6.162 6.162 0 3.405 2.76 6.162 6.162 6.162 3.405 0 6.162-2.76 6.162-6.162 0-3.405-2.76-6.162-6.162-6.162zM12 16c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zm7.846-10.405c0 .795-.646 1.44-1.44 1.44-.795 0-1.44-.646-1.44-1.44 0-.794.646-1.439 1.44-1.439.793-.001 1.44.645 1.44 1.439z", "linkedin": "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z", "youtube": "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z", "chat": "M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z", "share": "M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"};
  var SOCIALS = [
    { id: 'whatsapp', name: 'WhatsApp', color: '#25D366', url: 'https://wa.me/2349067862223' },
    { id: 'facebook', name: 'Facebook', color: '#1877F2', url: 'https://www.facebook.com/share/1A75iHCBmb/?mibextid=wwXIfr' },
    { id: 'instagram', name: 'Instagram', color: 'linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)', url: 'https://www.instagram.com/krishnyansh_zenova_peaks' },
    { id: 'linkedin', name: 'LinkedIn', color: '#0A66C2', url: 'https://www.linkedin.com/in/ruby-garg-5a420881' },
    { id: 'youtube', name: 'YouTube', color: '#FF0000', url: 'https://youtube.com/@zenovapeaktechhub' }
  ];
  function svgIcon(name, fill, size) {
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICON[name]); p.setAttribute('fill', fill); s.appendChild(p);
    return s;
  }
  function socialLink(item, size) {
    var a = document.createElement('a');
    a.href = item.url; a.target = '_blank'; a.rel = 'noopener'; a.title = item.name;
    a.setAttribute('aria-label', item.name); a.setAttribute('data-social', item.id);
    a.style.cssText = 'width:' + size + 'px;height:' + size + 'px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 4px 12px rgba(0,0,0,.3);background:' + item.color;
    a.appendChild(svgIcon(item.id, '#fff', Math.round(size * 0.55)));
    return a;
  }
  // Zenova's own pages: turn the footer social names and the WhatsApp bubble into real brand icons
  function upgradePage() {
    var fl = document.querySelector('.wa-float');
    if (fl) { fl.textContent = ''; fl.appendChild(svgIcon('whatsapp', '#fff', 30)); }
    var link = document.querySelector('.site-footer a[href*="facebook.com"]');
    var list = link && link.closest('ul');
    if (list) {
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap';
      SOCIALS.forEach(function (x) { row.appendChild(socialLink(x, 42)); });
      list.parentNode.replaceChild(row, list);
    }
    var path = location.pathname;
    var hero = (path === '/' || path === '/index.html') && document.querySelector('.hero .wrap');
    if (hero) {
      var h = document.createElement('div');
      h.style.cssText = 'display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:18px';
      SOCIALS.forEach(function (x) { h.appendChild(socialLink(x, 46)); });
      hero.appendChild(h);
    }
  }

  var BRAND_CONFIG = {
    zenova_fresh: { title: 'Zenova Fresh', subtitle: 'Instant essentials, absolute freshness', accent: '#10B981', greeting: 'Welcome to Zenova Fresh! What would you like to order today?' },
    clickpeqr: { title: 'ClickPeQR Support', subtitle: 'Scan & Pay Direct to Bank', accent: '#0BA4DB', greeting: 'Welcome to ClickPeQR! How can I help you today?' },
    altraai: { title: 'AltraAI', subtitle: '24/7 AI Assistant', accent: '#C9A86A', greeting: 'Hi, I am AltraAI. How can I help your business today?' },
    zenova_peaks: { title: 'Zenova Peaks', subtitle: 'Ask us anything, 24/7', accent: '#00B894', greeting: 'Hi, I am AltraAI from Zenova Peaks. How can I help you today?' }
  };
  var cfg = BRAND_CONFIG[BRAND] || BRAND_CONFIG.zenova_peaks;

  function boot() {
  var style = document.createElement('style');
  style.textContent =
    '#zCareWrap{position:fixed;bottom:18px;right:18px;z-index:99999;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}' +
    '#zCareBtn{width:58px;height:58px;border-radius:50%;background:' + cfg.accent + ';color:#04222B;border:2px solid #fff;font-size:25px;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center}' +
    '#zCareWin{display:none;position:fixed;bottom:88px;right:18px;width:340px;max-width:calc(100vw - 28px);height:min(440px,calc(100vh - 110px));background:#04222B;color:#fff;border:1px solid ' + cfg.accent + ';border-radius:18px;flex-direction:column;overflow:hidden;box-shadow:0 18px 46px rgba(0,0,0,.55)}' +
    '#zCareMsgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}' +
    '.zMsg{padding:9px 12px;border-radius:14px;max-width:86%;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}' +
    '.zBot{align-self:flex-start;background:#0A4A5A;color:#fff}' +
    '.zUsr{align-self:flex-end;background:' + cfg.accent + ';color:#001a14;font-weight:600}' +
    '#zCareInp{flex:1;background:#06303D;border:1px solid rgba(255,255,255,.25);color:#fff;padding:10px 12px;border-radius:20px;font-size:14px;outline:none}' +
    '#zCareInp:focus{border-color:' + cfg.accent + '}';
  document.head.appendChild(style);

  function el(tag, props, css) {
    var e = document.createElement(tag);
    if (props) for (var k in props) e[k] = props[k];
    if (css) e.style.cssText = css;
    return e;
  }

  var wrap = el('div', { id: 'zCareWrap' });
  var win = el('div', { id: 'zCareWin' });
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-label', cfg.title);

  var head = el('div', null, 'background:' + cfg.accent + ';color:#04222B;padding:12px 14px;font-weight:800;display:flex;justify-content:space-between;align-items:center');
  var titleBox = el('div');
  titleBox.appendChild(el('div', { textContent: cfg.title }, 'font-size:15px'));
  titleBox.appendChild(el('div', { textContent: cfg.subtitle }, 'font-size:11px;opacity:.85;font-weight:600'));
  var tools = el('div', null, 'display:flex;gap:8px;align-items:center');
  var voiceBtn = el('button', { textContent: '\uD83C\uDF99\uFE0F', title: 'Speak your question' }, 'background:#04222B;color:#fff;border:0;border-radius:999px;padding:5px 9px;font-size:13px;cursor:pointer');
  voiceBtn.setAttribute('aria-label', 'Speak your question');
  var closeBtn = el('button', { textContent: '\u00D7', title: 'Close' }, 'background:none;border:0;cursor:pointer;font-size:24px;line-height:1;color:#04222B');
  closeBtn.setAttribute('aria-label', 'Close chat');
  tools.appendChild(voiceBtn); tools.appendChild(closeBtn);
  head.appendChild(titleBox); head.appendChild(tools);

  var msgs = el('div', { id: 'zCareMsgs' });
  msgs.setAttribute('aria-live', 'polite');
  var bar = el('div', null, 'display:flex;padding:8px;gap:6px;border-top:1px solid rgba(255,255,255,.1)');
  var inp = el('input', { id: 'zCareInp', placeholder: 'Type your question...', maxLength: 500 });
  inp.setAttribute('aria-label', 'Type your question');
  var send = el('button', { textContent: 'Send' }, 'background:' + cfg.accent + ';color:#001a14;border:0;border-radius:20px;padding:10px 16px;font-weight:800;font-size:13px;cursor:pointer');
  bar.appendChild(inp); bar.appendChild(send);
  win.appendChild(head); win.appendChild(msgs); win.appendChild(bar);

  var btn = el('button', { id: 'zCareBtn', title: cfg.title });
  // Your own bot icon (bot-icon.png), also on client sites. White-Label clients get a plain chat symbol.
  function plainIcon() { btn.textContent = ''; btn.style.background = cfg.accent; btn.appendChild(svgIcon('chat', '#04222B', 28)); }
  if (BOT && cfg.poweredBy === false) plainIcon();
  else {
    var face = el('img', { src: API_BASE + '/bot-icon.png', alt: '' }, 'width:100%;height:100%;object-fit:cover;border-radius:50%;display:block');
    face.onerror = plainIcon;
    btn.style.background = '#fff';
    btn.style.padding = '0';
    btn.style.overflow = 'hidden';
    btn.appendChild(face);
  }
  btn.setAttribute('aria-label', 'Open chat');
  wrap.appendChild(win);
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:flex-end;gap:10px';
  var dock = null;
  if (!BOT) {
    // Floating business menu: WhatsApp and social pages
    dock = el('div', { id: 'zDock' }, 'display:none;flex-direction:column;gap:8px;align-items:center');
    SOCIALS.forEach(function (x) { dock.appendChild(socialLink(x, 44)); });
    var dockBtn = el('button', { id: 'zDockBtn', title: 'Connect with us' }, 'width:46px;height:46px;border-radius:50%;border:2px solid #fff;background:#F5B83D;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(0,0,0,.35);margin-right:6px');
    dockBtn.setAttribute('aria-label', 'Show WhatsApp and social media');
    dockBtn.setAttribute('aria-expanded', 'false');
    dockBtn.appendChild(svgIcon('share', '#04222B', 22));
    dockBtn.onclick = function () {
      var show = dock.style.display === 'none';
      dock.style.display = show ? 'flex' : 'none';
      dockBtn.setAttribute('aria-expanded', String(show));
      if (show) toggle(false);
    };
    wrap.appendChild(dock); wrap.appendChild(dockBtn);
  }
  wrap.appendChild(btn);
  document.body.appendChild(wrap);

  var history = [];
  var opened = false;
  function visitorId() {
    try {
      var v = localStorage.getItem('zp_visitor');
      if (!v) { v = 'v' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem('zp_visitor', v); }
      return v;
    } catch (e) { return 'anon' + Math.random().toString(36).slice(2, 10); }
  }
  if (cfg.poweredBy) {
    var pb = el('a', { href: 'https://www.krishnyanshzenovapeaks.com/altraai.html', target: '_blank', rel: 'noopener', textContent: 'Powered by AltraAI' }, 'text-align:center;font-size:11px;color:#94A3B8;padding:4px 0 6px;text-decoration:none;display:block');
    win.appendChild(pb);
  }

  function addMsg(txt, who) {
    var d = el('div', { className: 'zMsg ' + (who === 'user' ? 'zUsr' : 'zBot'), textContent: txt });
    msgs.appendChild(d);
    msgs.scrollTop = msgs.scrollHeight;
    return d;
  }

  function toggle(force) {
    var open = typeof force === 'boolean' ? force : win.style.display !== 'flex';
    win.style.display = open ? 'flex' : 'none';
    if (open && dock) dock.style.display = 'none';
    if (open && !opened) { opened = true; addMsg(cfg.greeting, 'bot'); }
    if (open) inp.focus();
  }
  btn.onclick = function () { toggle(); };
  closeBtn.onclick = function () { toggle(false); };

  var CONTACT_RE = /(\+?\d[\d\s-]{8,}\d)|([\w.+-]+@[\w-]+\.[\w.]+)/;

  async function sendQuery(text, speakOut) {
    var q = (text || inp.value).trim();
    if (!q) return;
    inp.value = '';
    addMsg(q, 'user');
    var thinking = addMsg('...', 'bot');
    var payload = { message: q, brand: BRAND, history: history.slice(-6) };
    if (BOT) payload.visitor = visitorId();
    var reply = 'Please WhatsApp +2349067862223 for quick help.';
    try {
      var r = await fetch(API_BASE + (BOT ? '/api/bot/' + encodeURIComponent(BOT) + '/chat' : '/api/altra-ai-chat'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      var d = await r.json();
      reply = d.reply || (d.error ? String(d.error) : reply);
    } catch (e) {
      reply = 'Connection problem. WhatsApp us: +2349067862223';
    }
    thinking.textContent = reply;
    history.push({ role: 'user', text: q }, { role: 'bot', text: reply });
    if (speakOut && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
    }
    // Zenova's own site: only save a lead when the visitor actually shares contact details (client assistants save leads on the server)
    if (!BOT && CONTACT_RE.test(q)) {
      var lead = { brand: BRAND, service: BRAND + ' Chat', raw: q };
      fetch(API_BASE + '/api/zenova-lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lead) }).catch(function () {});
    }
  }

  send.onclick = function () { sendQuery(); };
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') sendQuery(); });

  voiceBtn.onclick = function () {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { addMsg('Voice input works in Chrome or Safari. You can type your question instead.', 'bot'); return; }
    var rec = new SR();
    rec.lang = 'en-NG';
    rec.onresult = function (ev) { sendQuery(ev.results[0][0].transcript, true); };
    rec.start();
  };
  }

  if (!BOT) upgradePage();

  if (BOT) {
    // Client assistants (SaaS): load this workspace's own name, colour and greeting
    fetch(API_BASE + '/api/bot/' + encodeURIComponent(BOT) + '/config')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (c) {
        if (!c || !c.success) return;
        cfg = { title: c.name, subtitle: 'AI assistant, replies 24/7', accent: c.accent || '#00B894', greeting: c.greeting || 'Hi! How can I help you today?', poweredBy: c.poweredBy };
        boot();
      })
      .catch(function () {});
  } else {
    boot();
  }
})();
