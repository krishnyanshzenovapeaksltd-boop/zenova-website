(function () {
  if (window.__zenovaCareLoaded) return;
  window.__zenovaCareLoaded = true;

  var scriptEl = document.currentScript;
  var BRAND = (scriptEl && scriptEl.getAttribute('data-brand')) || 'zenova_peaks';
  var BOT = (scriptEl && scriptEl.getAttribute('data-bot')) || '';
  var API_BASE = 'https://www.krishnyanshzenovapeaks.com';
  try { if (scriptEl && scriptEl.src) API_BASE = new URL(scriptEl.src).origin; } catch (e) {}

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

  var btn = el('button', { id: 'zCareBtn', textContent: '\uD83D\uDCAC', title: cfg.title });
  btn.setAttribute('aria-label', 'Open chat');
  wrap.appendChild(win); wrap.appendChild(btn);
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
