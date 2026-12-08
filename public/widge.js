(function () {
  if (window.__zenovaCareLoaded) return;
  window.__zenovaCareLoaded = true;

  const scriptEl = document.currentScript;
  const BRAND = (scriptEl && scriptEl.getAttribute('data-brand')) || 'zenova_fresh';
  const API_BASE = 'https://www.krishnyanshzenovapeaks.com';

  const BRAND_CONFIG = {
    zenova_fresh: {
      title: 'Zenova Fresh Care',
      subtitle: 'Instant essentials, absolute freshness',
      accent: '#10B981',
      greeting: 'Welcome to Zenova Fresh! Need help with fresh fruits, vegetables, groceries, or your delivery order?'
    },
    clickpeqr: {
      title: 'ClickPeQR Support',
      subtitle: 'Scan & Pay Direct to Bank',
      accent: '#0BA4DB',
      greeting: 'Welcome to ClickPeQR! How can I assist with QR payments or merchant setup today?'
    },
    altraai: {
      title: 'AltraAI Support',
      subtitle: '24/7 AI Automation',
      accent: '#C9A86A',
      greeting: 'Hi! I am AltraAI. Ask me anything about automating your business!'
    },
    zenova_peaks: {
      title: 'Zenova Peaks Care',
      subtitle: 'RC-9810296 • Global Support',
      accent: '#00B894',
      greeting: 'Hello! Welcome to Krishnyansh Zenova Peaks Ltd. How can we help your business today?'
    }
  };

  const cfg = BRAND_CONFIG[BRAND] || BRAND_CONFIG.zenova_peaks;

  const style = document.createElement('style');
  style.textContent = `
    #zCareWrap{position:fixed;bottom:20px;right:20px;z-index:99999;font-family:Inter,system-ui,sans-serif}
    #zCareBtn{width:60px;height:60px;border-radius:50%;background:${cfg.accent};color:#04222B;border:2px solid #fff;font-size:26px;cursor:pointer;box-shadow:0 10px 28px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center}
    #zCareWin{display:none;position:fixed;bottom:92px;right:20px;width:350px;max-width:calc(100vw - 32px);height:450px;background:#04222B;color:#fff;border:1px solid ${cfg.accent};border-radius:18px;flex-direction:column;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.55)}
    #zCareMsgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
    .zMsg{padding:9px 12px;border-radius:14px;max-width:85%;font-size:13px;line-height:1.45}
    .zBot{align-self:flex-start;background:#0A4A5A;color:#fff}
    .zUsr{align-self:flex-end;background:${cfg.accent};color:#000;font-weight:600}
  `;
  document.head.appendChild(style);

  const wrap = document.createElement('div');
  wrap.id = 'zCareWrap';
  wrap.innerHTML = `
    <div id="zCareWin">
      <div style="background:${cfg.accent};color:#04222B;padding:12px 14px;font-weight:800;display:flex;justify-content:space-between;align-items:center">
        <div>
          <div style="font-size:14px">${cfg.title}</div>
          <div style="font-size:10px;opacity:.85">${cfg.subtitle}</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <button id="zVoiceBtn" title="Speak with AI" style="background:#04222B;color:#fff;border:0;border-radius:999px;padding:5px 9px;font-size:12px;cursor:pointer">🎙️</button>
          <span id="zCloseBtn" style="cursor:pointer;font-size:20px;padding:0 4px">×</span>
        </div>
      </div>
      <div id="zCareMsgs"><div class="zMsg zBot">${cfg.greeting}</div></div>
      <div style="display:flex;padding:8px;gap:6px;border-top:1px solid rgba(255,255,255,.1)">
        <input id="zCareInp" placeholder="Type or tap mic..." style="flex:1;background:#06303D;border:1px solid rgba(255,255,255,.2);color:#fff;padding:9px 12px;border-radius:20px;font-size:13px;outline:none">
        <button id="zSendBtn" style="background:${cfg.accent};color:#04222B;border:0;border-radius:20px;padding:9px 14px;font-weight:800;font-size:12px;cursor:pointer">Send</button>
      </div>
    </div>
    <button id="zCareBtn" title="${cfg.title}">💬</button>
  `;
  document.body.appendChild(wrap);

  const win = document.getElementById('zCareWin');
  const msgs = document.getElementById('zCareMsgs');
  const inp = document.getElementById('zCareInp');

  document.getElementById('zCareBtn').onclick = () => {
    win.style.display = win.style.display === 'flex' ? 'none' : 'flex';
  };
  document.getElementById('zCloseBtn').onclick = () => { win.style.display = 'none'; };

  function addMsg(txt, who) {
    const d = document.createElement('div');
    d.className = 'zMsg ' + (who === 'user' ? 'zUsr' : 'zBot');
    d.textContent = txt;
    msgs.appendChild(d);
    msgs.scrollTop = msgs.scrollHeight;
    return d;
  }

  async function sendQuery(text, speakOut = false) {
    const q = (text || inp.value).trim();
    if (!q) return;
    inp.value = '';
    addMsg(q, 'user');
    const thinking = addMsg('Thinking...', 'bot');

    try {
      const r = await fetch(`${API_BASE}/api/altra-ai-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: q, brand: BRAND })
      });
      const d = await r.json();
      thinking.textContent = d.reply || 'Please WhatsApp +2349067862223 for immediate help.';
      if (speakOut && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(thinking.textContent));
      }
    } catch (e) {
      thinking.textContent = 'Connection error. WhatsApp us: +2349067862223';
    }

    fetch(`${API_BASE}/api/zenova-lead`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brand: BRAND, service: `${BRAND} Customer Care`, raw: q })
    }).catch(() => {});
  }

  document.getElementById('zSendBtn').onclick = () => sendQuery();
  inp.addEventListener('keypress', e => { if (e.key === 'Enter') sendQuery(); });

  document.getElementById('zVoiceBtn').onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { alert('Voice input works best in Chrome or Safari.'); return; }
    const rec = new SR();
    rec.lang = 'en-NG';
    rec.onresult = ev => sendQuery(ev.results[0][0].transcript, true);
    rec.start();
  };
})();
