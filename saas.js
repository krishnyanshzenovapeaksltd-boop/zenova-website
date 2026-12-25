'use strict';
/**
 * saas.js: the multi-client AI automation platform inside the website.
 * Accounts and logins, workspaces (one bot per business), knowledge base, website/WhatsApp/Facebook/Instagram
 * channels, conversations and leads, 30-day subscriptions with monthly limits, AI Studio and admin tools.
 */
const crypto = require('crypto');

const DAY = 86400000;
const PERIOD_MS = 30 * DAY;
const GRACE_MS = 3 * DAY;
const ALL_CH = ['website', 'whatsapp', 'facebook', 'instagram'];

// Limits per plan. Prices live in server.js (PLANS). Edit the numbers here to change limits.
const PRODUCTS = {
  'free': { product: 'altra', name: 'Free Sandbox', workspaces: 1, channels: ['website'], replies: 50, kb: 2000 },
  'altra-starter': { product: 'altra', name: 'AltraAI Starter', workspaces: 1, channels: ['website', 'whatsapp'], replies: 1000, kb: 8000 },
  'altra-premium': { product: 'altra', name: 'AltraAI Premium', workspaces: 1, channels: ALL_CH, replies: 3000, kb: 20000 },
  'altra-pro': { product: 'altra', name: 'AltraAI Pro', workspaces: 1, channels: ALL_CH, replies: 10000, kb: 50000 },
  'altra-reseller': { product: 'altra', name: 'AltraAI Reseller', workspaces: 10, channels: ALL_CH, replies: 20000, kb: 20000 },
  'altra-whitelabel': { product: 'altra', name: 'AltraAI White-Label', workspaces: 25, channels: ALL_CH, replies: 40000, kb: 30000, whiteLabel: true },
  'ai-video-starter': { product: 'studio', name: 'Studio Starter', videos: 15, images: 60, maxSec: 5 },
  'ai-video-growth': { product: 'studio', name: 'Studio Growth', videos: 25, images: 150, maxSec: 10 },
  'ai-video-pro': { product: 'studio', name: 'Studio Pro', videos: 40, images: 300, maxSec: 15 }
};

const PAUSED = 'This assistant is not available right now. Please contact the business directly.';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TONES = ['friendly', 'professional', 'casual'];

function createSaas(ctx) {
  const { store, ENV, fetchFn } = ctx;
  const SITE_URL = ctx.SITE_URL;

  // ---------- crypto helpers ----------
  const secretSrc = (ENV.SESSION_SECRET || '').trim();
  if (!secretSrc) console.warn('SESSION_SECRET is not set: client logins will reset on every restart and channel tokens cannot be saved.');
  const signKey = crypto.createHash('sha256').update('zp-session:' + (secretSrc || crypto.randomBytes(16).toString('hex'))).digest();
  const encKey = secretSrc ? crypto.createHash('sha256').update('zp-enc:' + secretSrc).digest() : null;

  const b64 = buf => Buffer.from(buf).toString('base64url');
  const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, (e, k) => (e ? rej(e) : res(k))));
  async function hashPw(pw) { const salt = crypto.randomBytes(16); return 'scrypt$' + salt.toString('base64') + '$' + (await scrypt(pw, salt)).toString('base64'); }
  async function checkPw(pw, stored) {
    const [, s, h] = String(stored).split('$');
    if (!s || !h) return false;
    return safeEq((await scrypt(pw, Buffer.from(s, 'base64'))).toString('base64'), h);
  }
  function makeToken(accountId) {
    const p = b64(JSON.stringify({ a: accountId, exp: Date.now() + 14 * DAY }));
    return p + '.' + crypto.createHmac('sha256', signKey).update(p).digest('base64url');
  }
  function readToken(req) {
    const h = String(req.headers.authorization || '');
    const t = h.startsWith('Bearer ') ? h.slice(7) : '';
    const [p, s] = t.split('.');
    if (!p || !s || !safeEq(s, crypto.createHmac('sha256', signKey).update(p).digest('base64url'))) return null;
    try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.exp > Date.now() ? d.a : null; } catch (e) { return null; }
  }
  function encrypt(text) {
    if (!encKey) throw new Error('SESSION_SECRET is not set on the server');
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', encKey, iv);
    const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), enc].map(x => x.toString('base64')).join('.');
  }
  function decrypt(blob) {
    if (!encKey || !blob) return '';
    try {
      const [iv, tag, enc] = blob.split('.').map(x => Buffer.from(x, 'base64'));
      const d = crypto.createDecipheriv('aes-256-gcm', encKey, iv); d.setAuthTag(tag);
      return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
    } catch (e) { return ''; }
  }
  const newBotKey = () => 'bk_' + crypto.randomBytes(12).toString('base64url');
  const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

  // ---------- URL safety (lead webhooks) ----------
  function safeUrl(u) {
    try {
      const x = new URL(u);
      if (x.protocol !== 'https:') return false;
      const h = x.hostname.toLowerCase();
      if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(h) || h.includes(':')) return false;
      return true;
    } catch (e) { return false; }
  }
  async function postWebhook(url, payload) {
    if (!url || !safeUrl(url)) return;
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 5000);
    try { await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ac.signal }); } catch (e) {} finally { clearTimeout(t); }
  }

  // ---------- plans & subscriptions ----------
  async function activeSub(accountId, product) {
    const subs = await store.list('subscriptions', { account_id: accountId, product });
    const now = Date.now();
    return subs.filter(s => s.status === 'active' && new Date(s.period_end).getTime() + GRACE_MS > now)
      .sort((a, b) => new Date(b.period_end) - new Date(a.period_end))[0] || null;
  }
  async function altraPlan(accountId) {
    const sub = await activeSub(accountId, 'altra');
    if (sub && PRODUCTS[sub.plan_key]) {
      return { key: sub.plan_key, ...PRODUCTS[sub.plan_key], sub, period: 'p-' + sub.id, endsAt: sub.period_end, graceOnly: new Date(sub.period_end).getTime() < Date.now() };
    }
    return { key: 'free', ...PRODUCTS.free, sub: null, period: 'free-' + new Date().toISOString().slice(0, 7), endsAt: null, graceOnly: false };
  }
  async function grantSubscription(accountId, planKey, days, txRef) {
    const prod = PRODUCTS[planKey];
    const cur = await activeSub(accountId, prod.product);
    const now = Date.now();
    const base = cur ? Math.max(now, new Date(cur.period_end).getTime()) : now;
    if (cur) await store.update('subscriptions', { id: cur.id }, { status: 'replaced' });
    return store.insert('subscriptions', {
      account_id: accountId, product: prod.product, plan_key: planKey, status: 'active',
      period_start: new Date(now).toISOString(), period_end: new Date(base + days * DAY).toISOString(), tx_ref: txRef || ''
    });
  }
  // Called when a payment is confirmed (from server.js). Safe to call many times.
  async function onPaid(txRef) {
    try {
      const pp = await store.get('pending_payments', { tx_ref: txRef });
      if (!pp || pp.applied) return false;
      await store.update('pending_payments', { tx_ref: txRef }, { applied: true });
      await grantSubscription(pp.account_id, pp.plan_key, 30, txRef);
      return true;
    } catch (e) { console.error('onPaid error:', e.message); return false; }
  }

  // ---------- bot engine ----------
  function buildPrompt(ws) {
    const name = ws.brand_name || ws.name;
    const tone = { friendly: 'warm and friendly', professional: 'polite and professional', casual: 'relaxed and casual' }[ws.tone] || 'warm and friendly';
    return `You are the AI assistant for "${name}"${ws.industry ? `, a ${ws.industry} business` : ''}. Be ${tone}.
BUSINESS INFORMATION (the only source of facts you may use):
${ws.knowledge ? ws.knowledge : '(The owner has not added business details yet.)'}

Rules:
1. Reply in the same language the customer writes in.
2. Keep replies short: 1 to 3 sentences, 50 words maximum. Plain text only, no markdown, no bullet points.
3. Answer only from the business information above. If you do not know, say you will pass the question to the team and ask for the customer's name and phone number. Never invent prices, opening hours, stock or promises.
4. If the customer wants to buy or book, collect their name and phone number${ws.handoff_phone ? ` and mention they can also WhatsApp ${ws.handoff_phone}` : ''}.
5. End with at most one short question, only when it helps.`;
  }
  const PHONE_RE = /(\+?\d[\d\s().-]{7,}\d)/;
  const MAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
  function extractContact(t) {
    const e = t.match(MAIL_RE), p = t.match(PHONE_RE);
    const phone = p ? p[1].replace(/[^\d+]/g, '') : '';
    return { email: e ? e[0].toLowerCase() : '', phone: phone.replace(/\D/g, '').length >= 8 && phone.replace(/\D/g, '').length <= 15 ? phone : '' };
  }
  async function saveLead(ws, visitor, channel, name, text) {
    const c = extractContact(text);
    const contact = c.phone || c.email;
    if (!contact) return;
    if (await store.get('leads', { workspace_id: ws.id, contact })) return;
    const lead = await store.insert('leads', { workspace_id: ws.id, contact, name: clip(name, 80), phone: c.phone, email: c.email, message: clip(text, 400), source: channel, visitor });
    postWebhook(ws.lead_webhook, { event: 'new_lead', workspace: ws.name, name: lead.name, phone: lead.phone, email: lead.email, message: lead.message, source: channel, at: lead.created_at });
  }
  async function runBot({ ws, text, visitor, channel, history, count = true, name = '' }) {
    const acct = await store.get('accounts', { id: ws.account_id });
    if (!acct || acct.status !== 'active' || !ws.active) return { reply: PAUSED, limited: true };
    const plan = await altraPlan(ws.account_id);
    if (!plan.channels.includes(channel)) return { reply: PAUSED, limited: true };
    const all = await store.list('workspaces', { account_id: ws.account_id }, { order: 'created_at', desc: false });
    if (all.findIndex(w => w.id === ws.id) >= plan.workspaces) return { reply: PAUSED, limited: true };
    if (count && (await store.getUsage(ws.account_id, 'reply', plan.period)) >= plan.replies) return { reply: PAUSED, limited: true };

    let hist = history;
    if (!hist) {
      const rows = await store.list('messages', { workspace_id: ws.id, visitor, channel }, { limit: 8 });
      hist = rows.reverse().map(m => ({ role: m.role === 'bot' ? 'model' : 'user', text: m.text }));
    }
    while (hist.length && hist[0].role !== 'user') hist.shift();
    const out = await ctx.callGemini({ system: buildPrompt(ws), history: hist, message: text, maxTokens: 220, fallbackReply: 'Sorry, I could not answer right now. Please leave your name and phone number and the team will contact you.' });
    if (count) {
      await store.insert('messages', { workspace_id: ws.id, visitor, channel, role: 'user', text: clip(text, 1000) });
      await store.insert('messages', { workspace_id: ws.id, visitor, channel, role: 'bot', text: clip(out.reply, 1000) });
      if (out.model !== 'fallback') await store.incUsage(ws.account_id, 'reply', plan.period, 1);
      await saveLead(ws, visitor, channel, name, text);
    }
    return { reply: out.reply, model: out.model };
  }

  // ---------- Meta channels ----------
  const seen = new Set(), seenQ = [];
  function dupe(id) { if (!id) return false; if (seen.has(id)) return true; seen.add(id); seenQ.push(id); if (seenQ.length > 3000) seen.delete(seenQ.shift()); return false; }
  function parseMeta(body) {
    const evs = [];
    if (!body || !Array.isArray(body.entry)) return evs;
    for (const entry of body.entry) {
      for (const ch of entry.changes || []) {
        const v = ch.value || {};
        const pid = v.metadata && v.metadata.phone_number_id;
        for (const m of v.messages || []) {
          if (m.type === 'text' && m.text && m.text.body && m.from) {
            evs.push({ type: 'whatsapp', extId: pid ? String(pid) : '', from: String(m.from), name: (v.contacts && v.contacts[0] && v.contacts[0].profile && v.contacts[0].profile.name) || '', text: String(m.text.body), id: m.id });
          }
        }
      }
      for (const ev of entry.messaging || []) {
        if (ev.message && ev.message.text && !ev.message.is_echo && ev.sender && ev.sender.id) {
          evs.push({ type: body.object === 'instagram' ? 'instagram' : 'facebook', extId: String(entry.id), from: String(ev.sender.id), name: '', text: String(ev.message.text), id: ev.message.mid });
        }
      }
    }
    return evs;
  }
  async function sendChannel(ch, to, text) {
    const token = decrypt(ch.token_enc);
    if (!token) return;
    try {
      if (ch.type === 'whatsapp') {
        await fetchFn(`https://graph.facebook.com/v20.0/${encodeURIComponent(ch.ext_id)}/messages`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } })
        });
      } else {
        await fetchFn(`https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(token)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recipient: { id: to }, message: { text }, messaging_type: 'RESPONSE' })
        });
      }
    } catch (e) { console.error('send ' + ch.type + ' failed:', e.message); }
  }
  // Returns true when the event belongs to a client workspace (and was answered), false when nobody owns it.
  async function handleChannelEvent(ev, onlyWorkspaceId) {
    if (dupe(ev.id)) return true;
    const rows = ev.extId ? [await store.get('channels', { type: ev.type, ext_id: ev.extId })] : [];
    const ch = rows[0];
    if (!ch || (onlyWorkspaceId && ch.workspace_id !== onlyWorkspaceId)) return false;
    const ws = await store.get('workspaces', { id: ch.workspace_id });
    if (!ws) return false;
    const r = await runBot({ ws, text: ev.text.slice(0, 1000), visitor: ev.from, channel: ev.type, history: null, count: true, name: ev.name });
    await sendChannel(ch, ev.from, r.reply);
    return true;
  }

  // Turns a database error into a plain instruction (no keys or private data are shown)
  function dbHint(msg) {
    const m = String(msg).toLowerCase();
    if (m.includes('row-level security') || m.includes('permission denied')) return 'Database setup: SUPABASE_KEY in Render is not the service_role (secret) key. Change it, then redeploy.';
    if (m.includes('invalid api key') || m.includes('jwt') || m.includes('jws') || m.includes('unauthorized')) return 'Database setup: Supabase rejected the key. Copy the service_role key again into SUPABASE_KEY, then redeploy.';
    if (m.includes('fetch failed') || m.includes('enotfound') || m.includes('econnrefused')) return 'Database setup: the server cannot reach Supabase. Check SUPABASE_URL in Render (https://yourproject.supabase.co).';
    if (m.includes('could not find') || m.includes('does not exist') || m.includes('schema cache')) return 'Database setup: the zp_ tables were not found. Run the newest schema.sql in the same Supabase project as SUPABASE_URL.';
    return 'The database returned an error. Open the Render logs and look for the line starting "saas error".';
  }

  // ---------- express routes ----------
  function mount(app) {
    const wrap = fn => async (req, res) => {
      try { await fn(req, res); } catch (e) {
        console.error('saas error:', e.message);
        const db = /^Database error/.test(e.message);
        res.status(db ? 503 : 500).json({ success: false, error: db ? dbHint(e.message) : 'Something went wrong. Please try again.' });
      }
    };
    const auth = fn => wrap(async (req, res) => {
      const id = readToken(req);
      const acct = id && await store.get('accounts', { id });
      if (!acct || acct.status !== 'active') return res.status(401).json({ success: false, error: 'Please log in again.' });
      req.account = acct;
      return fn(req, res);
    });
    const ownWs = async (req, res) => {
      const ws = await store.get('workspaces', { id: String(req.params.id || '') });
      if (!ws || ws.account_id !== req.account.id) { res.status(404).json({ success: false, error: 'Workspace not found.' }); return null; }
      return ws;
    };
    const pubWs = ws => ({ id: ws.id, name: ws.name, industry: ws.industry, bot_key: ws.bot_key, greeting: ws.greeting, tone: ws.tone, accent: ws.accent, brand_name: ws.brand_name, handoff_phone: ws.handoff_phone, allowed_domains: ws.allowed_domains, lead_webhook: ws.lead_webhook, knowledge: ws.knowledge, active: ws.active });
    const newWorkspace = (accountId, name) => store.insert('workspaces', { account_id: accountId, name: clip(name, 80) || 'My Business', industry: '', bot_key: newBotKey(), greeting: 'Hi! How can I help you today?', tone: 'friendly', accent: '#00B894', brand_name: '', handoff_phone: '', allowed_domains: '', lead_webhook: '', knowledge: '', active: true });

    // --- auth ---
    app.post('/api/auth/signup', wrap(async (req, res) => {
      const b = req.body || {};
      const email = clip(b.email, 120).toLowerCase(), pw = String(b.password || '');
      if (!EMAIL_RE.test(email)) return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
      if (pw.length < 8 || pw.length > 100) return res.status(400).json({ success: false, error: 'Password must be at least 8 characters.' });
      if (!clip(b.name, 80)) return res.status(400).json({ success: false, error: 'Please enter your name.' });
      if (await store.get('accounts', { email })) return res.status(409).json({ success: false, error: 'An account with this email already exists. Please log in.' });
      const acct = await store.insert('accounts', { email, pass_hash: await hashPw(pw), name: clip(b.name, 80), phone: clip(b.phone, 30), business: clip(b.business, 80), status: 'active' });
      await newWorkspace(acct.id, b.business || b.name);
      res.json({ success: true, token: makeToken(acct.id) });
    }));
    app.post('/api/auth/login', wrap(async (req, res) => {
      const email = clip(req.body && req.body.email, 120).toLowerCase();
      const acct = await store.get('accounts', { email });
      const ok = acct && acct.status === 'active' && await checkPw(String((req.body && req.body.password) || ''), acct.pass_hash);
      if (!ok) return res.status(401).json({ success: false, error: 'Wrong email or password.' });
      res.json({ success: true, token: makeToken(acct.id) });
    }));
    app.post('/api/auth/password', auth(async (req, res) => {
      const b = req.body || {};
      if (!(await checkPw(String(b.current || ''), req.account.pass_hash))) return res.status(400).json({ success: false, error: 'Current password is wrong.' });
      if (String(b.next || '').length < 8) return res.status(400).json({ success: false, error: 'New password must be at least 8 characters.' });
      await store.update('accounts', { id: req.account.id }, { pass_hash: await hashPw(String(b.next)) });
      res.json({ success: true });
    }));

    async function summary(acct) {
      const plan = await altraPlan(acct.id);
      const used = await store.getUsage(acct.id, 'reply', plan.period);
      const wss = await store.list('workspaces', { account_id: acct.id }, { order: 'created_at', desc: false });
      const sSub = await activeSub(acct.id, 'studio');
      let studio = null;
      if (sSub && PRODUCTS[sSub.plan_key]) {
        const sp = PRODUCTS[sSub.plan_key], per = 'p-' + sSub.id;
        studio = { plan: sSub.plan_key, name: sp.name, endsAt: sSub.period_end, limits: { videos: sp.videos, images: sp.images, maxSec: sp.maxSec }, used: { videos: await store.getUsage(acct.id, 'video', per), images: await store.getUsage(acct.id, 'image', per) } };
      }
      return {
        success: true,
        account: { id: acct.id, email: acct.email, name: acct.name, phone: acct.phone, business: acct.business },
        plan: { key: plan.key, name: plan.name, workspaces: plan.workspaces, channels: plan.channels, replies: plan.replies, kb: plan.kb, whiteLabel: !!plan.whiteLabel, used, endsAt: plan.endsAt, graceOnly: plan.graceOnly },
        studio,
        workspaces: wss.map((w, i) => ({ ...pubWs(w), paused: i >= plan.workspaces })),
        siteUrl: SITE_URL
      };
    }
    app.get('/api/me', auth(async (req, res) => res.json(await summary(req.account))));
    app.put('/api/me', auth(async (req, res) => {
      const b = req.body || {};
      await store.update('accounts', { id: req.account.id }, { name: clip(b.name, 80) || req.account.name, phone: clip(b.phone, 30), business: clip(b.business, 80) });
      res.json({ success: true });
    }));
    app.delete('/api/me', auth(async (req, res) => {
      if (!(await checkPw(String((req.body && req.body.password) || ''), req.account.pass_hash))) return res.status(400).json({ success: false, error: 'Password is wrong.' });
      const id = req.account.id;
      for (const w of await store.list('workspaces', { account_id: id })) {
        for (const t of ['messages', 'leads', 'channels']) await store.del(t, { workspace_id: w.id });
      }
      for (const t of ['workspaces', 'subscriptions', 'pending_payments']) await store.del(t, { account_id: id });
      await store.del('accounts', { id });
      res.json({ success: true });
    }));

    // --- workspaces ---
    app.post('/api/workspaces', auth(async (req, res) => {
      const plan = await altraPlan(req.account.id);
      const n = (await store.list('workspaces', { account_id: req.account.id })).length;
      if (n >= plan.workspaces) return res.status(403).json({ success: false, error: `Your ${plan.name} plan allows ${plan.workspaces} workspace${plan.workspaces > 1 ? 's' : ''}. Upgrade to add more.` });
      if (!clip(req.body && req.body.name, 80)) return res.status(400).json({ success: false, error: 'Please enter a name.' });
      res.json({ success: true, workspace: pubWs(await newWorkspace(req.account.id, req.body.name)) });
    }));
    app.put('/api/workspaces/:id', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      const b = req.body || {}, patch = {};
      if (b.name !== undefined) { patch.name = clip(b.name, 80); if (!patch.name) return res.status(400).json({ success: false, error: 'Name cannot be empty.' }); }
      if (b.industry !== undefined) patch.industry = clip(b.industry, 60);
      if (b.greeting !== undefined) patch.greeting = clip(b.greeting, 200);
      if (b.tone !== undefined) patch.tone = TONES.includes(b.tone) ? b.tone : 'friendly';
      if (b.accent !== undefined) { if (!/^#[0-9a-fA-F]{6}$/.test(b.accent)) return res.status(400).json({ success: false, error: 'Colour must look like #00B894.' }); patch.accent = b.accent; }
      if (b.brand_name !== undefined) patch.brand_name = clip(b.brand_name, 60);
      if (b.handoff_phone !== undefined) patch.handoff_phone = clip(b.handoff_phone, 30);
      if (b.allowed_domains !== undefined) patch.allowed_domains = clip(b.allowed_domains, 300).toLowerCase().replace(/https?:\/\//g, '').replace(/[^a-z0-9.,\-]/g, '');
      if (b.lead_webhook !== undefined) { const u = clip(b.lead_webhook, 300); if (u && !safeUrl(u)) return res.status(400).json({ success: false, error: 'Lead webhook must be a public https:// address.' }); patch.lead_webhook = u; }
      if (b.active !== undefined) patch.active = !!b.active;
      if (b.knowledge !== undefined) {
        const plan = await altraPlan(req.account.id);
        const k = String(b.knowledge).slice(0, 60000);
        if (k.length > plan.kb) return res.status(400).json({ success: false, error: `Your ${plan.name} plan allows ${plan.kb} characters of business information. You entered ${k.length}.` });
        patch.knowledge = k;
      }
      await store.update('workspaces', { id: ws.id }, patch);
      res.json({ success: true, workspace: pubWs({ ...ws, ...patch }) });
    }));
    app.delete('/api/workspaces/:id', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      if ((await store.list('workspaces', { account_id: req.account.id })).length < 2) return res.status(400).json({ success: false, error: 'You need at least one workspace.' });
      for (const t of ['messages', 'leads', 'channels']) await store.del(t, { workspace_id: ws.id });
      await store.del('workspaces', { id: ws.id });
      res.json({ success: true });
    }));
    app.post('/api/workspaces/:id/test', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      const text = clip(req.body && req.body.message, 1000);
      if (!text) return res.status(400).json({ success: false, error: 'Type a message to test.' });
      const hist = (Array.isArray(req.body.history) ? req.body.history : []).slice(-6).map(h => ({ role: h.role === 'bot' ? 'model' : 'user', text: clip(h.text, 500) })).filter(h => h.text);
      const r = await runBot({ ws, text, visitor: 'test', channel: 'website', history: hist, count: false });
      res.json({ success: true, reply: r.reply });
    }));

    // --- channels ---
    const chPublic = (ch, ws) => ({ type: ch.type, ext_id: ch.ext_id, has_token: !!ch.token_enc, verify_token: ch.verify_token, webhook_url: `${SITE_URL}/webhook/ws/${ws.bot_key}`, created_at: ch.created_at });
    app.get('/api/workspaces/:id/channels', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      res.json({ success: true, channels: (await store.list('channels', { workspace_id: ws.id })).map(c => chPublic(c, ws)), shared_webhook: `${SITE_URL}/webhook` });
    }));
    app.put('/api/workspaces/:id/channels/:type', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      const type = String(req.params.type);
      if (!['whatsapp', 'facebook', 'instagram'].includes(type)) return res.status(400).json({ success: false, error: 'Unknown channel.' });
      const plan = await altraPlan(req.account.id);
      if (!plan.channels.includes(type)) return res.status(403).json({ success: false, error: `${type} is not included in your ${plan.name} plan. Upgrade to use it.` });
      const b = req.body || {};
      const ext = clip(b.ext_id, 64), token = clip(b.token, 600);
      if (!/^[0-9A-Za-z_-]{3,64}$/.test(ext)) return res.status(400).json({ success: false, error: 'The ID looks wrong. Copy it exactly from Meta.' });
      const taken = await store.get('channels', { type, ext_id: ext });
      if (taken && taken.workspace_id !== ws.id) return res.status(409).json({ success: false, error: 'This account is already connected to another workspace.' });
      const existing = await store.get('channels', { workspace_id: ws.id, type });
      if (!existing && token.length < 20) return res.status(400).json({ success: false, error: 'Please paste the access token from Meta.' });
      const patch = { ext_id: ext };
      if (token) patch.token_enc = encrypt(token);
      if (b.app_secret) patch.secret_enc = encrypt(clip(b.app_secret, 100));
      let ch;
      if (existing) { await store.update('channels', { id: existing.id }, patch); ch = { ...existing, ...patch }; }
      else ch = await store.insert('channels', { workspace_id: ws.id, type, verify_token: crypto.randomBytes(10).toString('hex'), ...patch });
      res.json({ success: true, channel: chPublic(ch, ws) });
    }));
    app.delete('/api/workspaces/:id/channels/:type', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      await store.del('channels', { workspace_id: ws.id, type: String(req.params.type) });
      res.json({ success: true });
    }));

    // --- conversations & leads ---
    app.get('/api/workspaces/:id/conversations', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      const rows = await store.list('messages', { workspace_id: ws.id }, { limit: 600 });
      const map = new Map();
      for (const m of rows) {
        const k = m.channel + '|' + m.visitor;
        if (!map.has(k)) map.set(k, { visitor: m.visitor, channel: m.channel, last_at: m.created_at, preview: m.text.slice(0, 80), count: 0 });
        map.get(k).count++;
      }
      res.json({ success: true, conversations: [...map.values()].slice(0, 60) });
    }));
    app.get('/api/workspaces/:id/conversations/:channel/:visitor', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      const rows = await store.list('messages', { workspace_id: ws.id, channel: String(req.params.channel), visitor: String(req.params.visitor) }, { limit: 200 });
      res.json({ success: true, messages: rows.reverse().map(m => ({ role: m.role, text: m.text, at: m.created_at })) });
    }));
    app.get('/api/workspaces/:id/leads', auth(async (req, res) => {
      const ws = await ownWs(req, res); if (!ws) return;
      res.json({ success: true, leads: (await store.list('leads', { workspace_id: ws.id }, { limit: 500 })).map(l => ({ id: l.id, name: l.name, phone: l.phone, email: l.email, message: l.message, source: l.source, at: l.created_at })) });
    }));

    // --- public bot (website widget) ---
    const originOk = (req, ws) => {
      if (!ws.allowed_domains) return true;
      let host = '';
      try { host = new URL(req.headers.origin || req.headers.referer || '').hostname.toLowerCase(); } catch (e) {}
      return ws.allowed_domains.split(',').filter(Boolean).some(d => host === d || host.endsWith('.' + d));
    };
    app.get('/api/bot/:key/config', wrap(async (req, res) => {
      const ws = await store.get('workspaces', { bot_key: String(req.params.key) });
      if (!ws || !ws.active || !originOk(req, ws)) return res.status(404).json({ success: false });
      const plan = await altraPlan(ws.account_id);
      res.json({ success: true, name: ws.brand_name || ws.name, greeting: ws.greeting, accent: ws.accent, poweredBy: !plan.whiteLabel });
    }));
    app.post('/api/bot/:key/chat', wrap(async (req, res) => {
      const ws = await store.get('workspaces', { bot_key: String(req.params.key) });
      if (!ws || !originOk(req, ws)) return res.status(404).json({ success: false, error: 'Assistant not found.' });
      const text = clip(req.body && req.body.message, 1000);
      if (!text) return res.status(400).json({ success: false, error: 'Message required.' });
      const visitor = String((req.body && req.body.visitor) || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'anon';
      const hist = (Array.isArray(req.body.history) ? req.body.history : []).slice(-6).map(h => ({ role: h.role === 'bot' ? 'model' : 'user', text: clip(h.text, 500) })).filter(h => h.text);
      const r = await runBot({ ws, text, visitor, channel: 'website', history: hist, count: true });
      res.json({ success: true, reply: r.reply });
    }));

    // --- per-workspace Meta webhook (client's own Meta app) ---
    app.get('/webhook/ws/:key', wrap(async (req, res) => {
      const ws = await store.get('workspaces', { bot_key: String(req.params.key) });
      if (ws && req.query['hub.mode'] === 'subscribe') {
        const chs = await store.list('channels', { workspace_id: ws.id });
        if (chs.some(c => safeEq(String(req.query['hub.verify_token'] || ''), c.verify_token))) return res.status(200).send(String(req.query['hub.challenge'] || ''));
      }
      res.sendStatus(403);
    }));
    app.post('/webhook/ws/:key', wrap(async (req, res) => {
      const ws = await store.get('workspaces', { bot_key: String(req.params.key) });
      if (!ws) return res.sendStatus(404);
      const chs = await store.list('channels', { workspace_id: ws.id });
      const secrets = chs.map(c => decrypt(c.secret_enc)).filter(Boolean);
      if (secrets.length) {
        const sig = String(req.headers['x-hub-signature-256'] || '');
        const good = req.rawBody && secrets.some(s => safeEq(sig, 'sha256=' + crypto.createHmac('sha256', s).update(req.rawBody).digest('hex')));
        if (!good) return res.sendStatus(401);
      }
      res.sendStatus(200);
      for (const ev of parseMeta(req.body)) { try { await handleChannelEvent(ev, ws.id); } catch (e) { console.error('ws webhook event failed:', e.message); } }
    }));

    // --- billing ---
    app.get('/api/billing/plans', (_req, res) => {
      res.json({ success: true, plans: Object.keys(PRODUCTS).filter(k => ctx.PLANS[k]).map(k => ({ key: k, ...PRODUCTS[k], usd: ctx.PLANS[k].usd, ngn: ctx.PLANS[k].ngn })) });
    });
    app.post('/api/billing/checkout', auth(async (req, res) => {
      const b = req.body || {};
      const key = String(b.plan || ''), prod = PRODUCTS[key], price = ctx.PLANS[key];
      if (!prod || !price || key === 'free') return res.status(400).json({ success: false, error: 'Unknown plan.' });
      const currency = b.currency === 'USD' ? 'USD' : 'NGN';
      const gateway = b.gateway === 'flutterwave' ? 'flutterwave' : 'paystack';
      const r = await ctx.initPayment({ gateway, planKey: key, currency, name: req.account.name, email: req.account.email, phone: req.account.phone, redirectPage: prod.product === 'studio' ? 'studio.html' : 'app.html' });
      if (r.success) await store.insert('pending_payments', { tx_ref: r.txRef, account_id: req.account.id, product: prod.product, plan_key: key, applied: false });
      res.json(r);
    }));

    // --- AI Studio (login + active Studio subscription) ---
    async function studioAccess(req, res) {
      if (ctx.isAdmin(req)) return { admin: true, limits: { videos: 9999, images: 9999, maxSec: 15 }, used: { videos: 0, images: 0 } };
      const id = readToken(req);
      const acct = id && await store.get('accounts', { id });
      if (!acct || acct.status !== 'active') { res.status(401).json({ success: false, error: 'Please log in to use the Studio.' }); return null; }
      const sub = await activeSub(acct.id, 'studio');
      if (!sub || !PRODUCTS[sub.plan_key]) { res.status(402).json({ success: false, error: 'You need an active AI Studio plan. Subscribe below.' }); return null; }
      const sp = PRODUCTS[sub.plan_key], per = 'p-' + sub.id;
      return { acct, per, limits: { videos: sp.videos, images: sp.images, maxSec: sp.maxSec }, used: { videos: await store.getUsage(acct.id, 'video', per), images: await store.getUsage(acct.id, 'image', per) }, name: sp.name, endsAt: sub.period_end };
    }
    app.get('/api/studio/status', wrap(async (req, res) => {
      const a = await studioAccess(req, res); if (!a) return;
      res.json({ success: true, plan: a.name || 'Admin', endsAt: a.endsAt || null, limits: a.limits, used: a.used });
    }));
    app.post('/api/generate-image', wrap(async (req, res) => {
      const a = await studioAccess(req, res); if (!a) return;
      if (!a.admin && a.used.images >= a.limits.images) return res.status(429).json({ success: false, error: `Image credits used up (${a.used.images}/${a.limits.images}). They reset when you renew.` });
      const prompt = clip(req.body && req.body.prompt, 1500);
      const aspect = ['1:1', '16:9', '9:16', '4:3'].includes(req.body && req.body.aspectRatio) ? req.body.aspectRatio : '1:1';
      if (!prompt) return res.status(400).json({ success: false, error: 'Describe the image first.' });
      if (!ENV.GEMINI_API_KEY) return res.json({ success: false, error: 'Image generation is not configured yet.' });
      const r = await fetchFn('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-image:generateContent', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ENV.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect } } })
      });
      const d = await r.json();
      if (d.error) return res.json({ success: false, error: d.error.message });
      const part = (d.candidates?.[0]?.content?.parts || []).find(p => p.inlineData && p.inlineData.data);
      if (!part) return res.json({ success: false, error: 'No image was returned. Try a different description.' });
      let used = a.used.images + 1;
      if (!a.admin) used = await store.incUsage(a.acct.id, 'image', a.per, 1);
      const mime = part.inlineData.mimeType || 'image/png';
      res.json({ success: true, imageUrl: `data:${mime};base64,${part.inlineData.data}`, usage: { imagesLeft: Math.max(0, a.limits.images - used), imagesMax: a.limits.images } });
    }));
    app.post('/api/generate-video', wrap(async (req, res) => {
      const a = await studioAccess(req, res); if (!a) return;
      if (!a.admin && a.used.videos >= a.limits.videos) return res.status(429).json({ success: false, error: `Video credits used up (${a.used.videos}/${a.limits.videos}). They reset when you renew.` });
      const prompt = clip(req.body && req.body.prompt, 1500);
      const aspect = ['16:9', '9:16', '1:1'].includes(req.body && req.body.aspectRatio) ? req.body.aspectRatio : '16:9';
      if (!prompt) return res.status(400).json({ success: false, error: 'Describe the video first.' });
      if (!ENV.GEMINI_API_KEY) return res.json({ success: false, error: 'Video generation is not configured yet.' });
      const sec = Math.min(parseInt(String((req.body && req.body.duration) || '5').replace(/\D/g, ''), 10) || 5, a.limits.maxSec);
      const r = await fetchFn('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ENV.GEMINI_API_KEY },
        body: JSON.stringify({ model: 'gemini-omni-1.2-flash', input: prompt, response_modalities: ['VIDEO'], response_format: { type: 'video', duration: sec + 's', aspect_ratio: aspect, resolution: '720p' }, background: true })
      });
      const d = await r.json();
      if (d.error || !d.id) return res.json({ success: false, error: (d.error && d.error.message) || 'Could not start the video.' });
      let used = a.used.videos + 1;
      if (!a.admin) used = await store.incUsage(a.acct.id, 'video', a.per, 1);
      res.json({ success: true, interactionId: d.id, duration: sec + 's', usage: { videosLeft: Math.max(0, a.limits.videos - used), videosMax: a.limits.videos } });
    }));
    app.get('/api/generate-video/status/:id', wrap(async (req, res) => {
      if (!ENV.GEMINI_API_KEY) return res.json({ success: false, error: 'Video generation is not configured yet.' });
      const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(req.params.id)}`, { headers: { 'x-goog-api-key': ENV.GEMINI_API_KEY } });
      const d = await r.json();
      if (d.error) return res.json({ success: false, error: d.error.message });
      const v = (d.outputs || []).find(o => o.type === 'video' || (o.mime_type && o.mime_type.startsWith('video/')));
      res.json({ success: true, status: d.status, videoUrl: (v && (v.uri || v.url)) || null });
    }));

    // --- admin ---
    app.get('/api/admin/saas', ctx.checkAdmin, wrap(async (_req, res) => {
      const accts = await store.list('accounts', {}, { limit: 200 });
      const out = [];
      for (const a of accts) {
        const plan = await altraPlan(a.id);
        const sSub = await activeSub(a.id, 'studio');
        out.push({
          id: a.id, name: a.name, email: a.email, phone: a.phone, business: a.business, status: a.status, created: a.created_at,
          workspaces: (await store.list('workspaces', { account_id: a.id })).length,
          plan: plan.key, planEnds: plan.endsAt, replies: await store.getUsage(a.id, 'reply', plan.period), repliesMax: plan.replies,
          studio: sSub ? sSub.plan_key : '', studioEnds: sSub ? sSub.period_end : ''
        });
      }
      res.json({ success: true, accounts: out });
    }));
    app.post('/api/admin/saas/grant', ctx.checkAdmin, wrap(async (req, res) => {
      const b = req.body || {};
      const acct = await store.get('accounts', { id: String(b.accountId || '') });
      const key = String(b.planKey || ''), days = Math.max(1, Math.min(366, parseInt(b.days, 10) || 30));
      if (!acct || !PRODUCTS[key] || key === 'free') return res.status(400).json({ success: false, error: 'Account or plan not found.' });
      await grantSubscription(acct.id, key, days, 'ADMIN-GRANT');
      res.json({ success: true });
    }));
    app.post('/api/admin/saas/status', ctx.checkAdmin, wrap(async (req, res) => {
      const st = req.body && req.body.status === 'suspended' ? 'suspended' : 'active';
      const n = await store.update('accounts', { id: String((req.body && req.body.accountId) || '') }, { status: st });
      res.json({ success: n > 0 });
    }));
    app.post('/api/admin/saas/reset-password', ctx.checkAdmin, wrap(async (req, res) => {
      const acct = await store.get('accounts', { id: String((req.body && req.body.accountId) || '') });
      if (!acct) return res.status(404).json({ success: false, error: 'Account not found.' });
      const temp = crypto.randomBytes(9).toString('base64url');
      await store.update('accounts', { id: acct.id }, { pass_hash: await hashPw(temp) });
      res.json({ success: true, temporaryPassword: temp });
    }));
  }

  return { mount, onPaid, parseMeta, handleChannelEvent, grantSubscription, PRODUCTS, runBot, _internal: { altraPlan, activeSub } };
}

module.exports = { createSaas, PRODUCTS };
