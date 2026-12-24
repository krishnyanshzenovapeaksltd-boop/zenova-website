const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { createStore } = require('./store');
const { createSaas } = require('./saas');
require('dotenv').config();

// ===== ENVIRONMENT NORMALIZATION =====
const ENV = process.env;
ENV.META_API_KEY = (ENV.META_API_KEY || ENV.MODEL_API_KEY || '').trim();
ENV.MODEL_API_KEY = (ENV.MODEL_API_KEY || ENV.META_API_KEY || '').trim();
ENV.GEMINI_API_KEY = (ENV.GEMINI_API_KEY || ENV.GEMINI_KEY || '').trim();
ENV.SUPABASE_URL = (ENV.SUPABASE_URL || ENV.SUPA_BASE_URL || '').trim();
ENV.SUPABASE_KEY = (ENV.SUPABASE_KEY || ENV.SUPA_BASE_KEY || ENV.SUPABASE_ANON_KEY || '').trim();
ENV.SITE_URL = (ENV.SITE_URL || 'https://www.krishnyanshzenovapeaks.com').trim().replace(/\/+$/, '');
ENV.FLUTTERWAVE_SECRET_KEY = (ENV.FLUTTERWAVE_SECRET_KEY || ENV.FLW_SECRET || '').trim();
ENV.FLUTTERWAVE_PUBLIC_KEY = (ENV.FLUTTERWAVE_PUBLIC_KEY || ENV.FLW_PUBLIC_KEY || '').trim();
ENV.PAYSTACK_SECRET_KEY = (ENV.PAYSTACK_SECRET_KEY || ENV.PAYSTACK_SECRET || '').trim();
ENV.PAYSTACK_PUBLIC_KEY = (ENV.PAYSTACK_PUBLIC_KEY || ENV.PAYSTACK_PUBLIC || '').trim();
ENV.ADMIN_PASSWORD = (ENV.ADMIN_PASS || ENV.ADMIN_PASSWORD || '').trim();
ENV.TWILIO_ACCOUNT_SID = (ENV.TWILIO_ACCOUNT_SID || '').trim();
ENV.TWILIO_AUTH_TOKEN = (ENV.TWILIO_AUTH_TOKEN || '').trim();
ENV.TWILIO_PHONE_NUMBER = (ENV.TWILIO_PHONE_NUMBER || '').trim();

try {
  global.WebSocket = require('ws');
} catch (e) {
  console.log('ws package not loaded:', e.message);
}

let fetchFn = global.fetch;
if (!fetchFn) {
  try {
    const nf = require('node-fetch');
    fetchFn = nf.default || nf;
  } catch (e) {
    console.error('Fetch unavailable:', e.message);
  }
}

const SITE_URL = ENV.SITE_URL;
const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => { req.rawBody = buf; } // needed for webhook signature checks
}));
app.use(express.urlencoded({ extended: true }));

// ===== IN-MEMORY FALLBACK STORES =====
const MEMORY_CLIENTS = [];
const MEMORY_LEADS = [];
const MEMORY_ORDERS = [];
const PROCESSED_WEBHOOK_REFS = new Set();

// ===== ADMIN AUTH (password is exchanged once for a 12-hour token) =====
function safeEq(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function adminKey() {
  return crypto.createHash('sha256').update('zenova-admin:' + ENV.ADMIN_PASSWORD).digest();
}
function makeAdminToken() {
  const p = Buffer.from(JSON.stringify({ exp: Date.now() + 12 * 3600 * 1000 })).toString('base64url');
  const s = crypto.createHmac('sha256', adminKey()).update(p).digest('base64url');
  return p + '.' + s;
}
function isAdmin(req) {
  if (!ENV.ADMIN_PASSWORD) return false;
  const [p, s] = String(req.headers['x-admin-token'] || '').split('.');
  if (!p || !s) return false;
  const expect = crypto.createHmac('sha256', adminKey()).update(p).digest('base64url');
  if (!safeEq(s, expect)) return false;
  try { return JSON.parse(Buffer.from(p, 'base64url').toString()).exp > Date.now(); } catch (e) { return false; }
}
function checkAdmin(req, res, next) {
  if (!ENV.ADMIN_PASSWORD) return res.status(500).json({ error: 'ADMIN_PASS not set in Render ENV' });
  if (isAdmin(req)) return next();
  return res.status(401).json({ success: false, error: 'Admin Locked' });
}

// ===== SERVICE CATALOG (single source of truth for prices) =====
const PLANS = {
  'consultancy': { name: 'Business Consultancy', usd: 32, ngn: 49000 },
  'gbp': { name: 'GBP & Map', usd: 36, ngn: 55000 },
  'altra-starter': { name: 'Altra AI Starter', usd: 43, ngn: 65000 },
  'altra-premium': { name: 'Altra AI Premium', usd: 80, ngn: 120000 },
  'altra-pro': { name: 'Altra AI Pro', usd: 133, ngn: 200000 },
  'altra-reseller': { name: 'Altra AI Reseller', usd: 200, ngn: 320000 },
  'altra-whitelabel': { name: 'Altra AI White-Label', usd: 250, ngn: 400000 },
  'google-ads-starter': { name: 'Google Ads Starter', usd: 50, ngn: 75000 },
  'google-ads-growth': { name: 'Google Ads Growth', usd: 83, ngn: 125000 },
  'google-ads-scale': { name: 'Google Ads Pro', usd: 166, ngn: 250000 },
  'branding-essential': { name: 'Branding Pack - Essential', usd: 43, ngn: 65000 },
  'branding-premium': { name: 'Branding Pack - Premium', usd: 83, ngn: 125000 },
  'branding-complete': { name: 'Branding Pack - Complete', usd: 166, ngn: 250000 },
  'website-landing': { name: 'Website Development - Landing', usd: 80, ngn: 120000 },
  'website-backend': { name: 'Website Development - Landing + Backend', usd: 166, ngn: 250000 },
  'website-full': { name: 'Website Development - Full Stack', usd: 366, ngn: 550000 },
  'ai-video-starter': { name: 'AI Video & Image Studio - Starter', usd: 33, ngn: 50000 },
  'ai-video-growth': { name: 'AI Video & Image Studio - Growth', usd: 50, ngn: 75000 },
  'ai-video-pro': { name: 'AI Video & Image Studio - Pro', usd: 80, ngn: 120000 },
  'cac-bn': { name: 'CAC Registration - BN', usd: 40, ngn: 60000 },
  'cac-ltd': { name: 'CAC Registration - Ltd', usd: 100, ngn: 150000 },
  'cac-ngo': { name: 'CAC Registration - NGO', usd: 146, ngn: 220000 },
  'scuml': { name: 'SCUML / TIN Setup', usd: 33, ngn: 50000 },
  'smedan': { name: 'SMEDAN Registration', usd: 23, ngn: 35000 }
};
const REDIRECT_PAGES = ['altraai.html', 'studio.html', 'register.html', 'index.html', 'app.html'];
const SUBSCRIPTION_KEYS = ['altra-starter', 'altra-premium', 'altra-pro', 'altra-reseller', 'altra-whitelabel', 'ai-video-starter', 'ai-video-growth', 'ai-video-pro'];

function parseCleanNumber(val) {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  return Number(String(val).replace(/[^0-9.]/g, '')) || 0;
}

function findPlan(key, fallbackName, fallbackAmount, currency = 'NGN') {
  const numAmt = parseCleanNumber(fallbackAmount);
  if (!key) {
    return { name: fallbackName || 'Zenova Service', usd: currency === 'USD' ? numAmt : 0, ngn: currency === 'NGN' ? numAmt : 0 };
  }
  const k = String(key).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
  if (PLANS[k]) return PLANS[k];
  if (k.includes('altra') && k.includes('reseller')) return PLANS['altra-reseller'];
  if (k.includes('altra') && k.includes('white')) return PLANS['altra-whitelabel'];
  if (k.includes('altra') && k.includes('starter')) return PLANS['altra-starter'];
  if (k.includes('altra') && k.includes('premium')) return PLANS['altra-premium'];
  if (k.includes('altra') && k.includes('pro')) return PLANS['altra-pro'];
  if (k.includes('consult')) return PLANS['consultancy'];
  if (k.includes('gbp') || k.includes('map')) return PLANS['gbp'];
  if (k.includes('ads') && k.includes('growth')) return PLANS['google-ads-growth'];
  if (k.includes('ads') && k.includes('pro')) return PLANS['google-ads-scale'];
  if (k.includes('ads')) return PLANS['google-ads-starter'];
  if (k.includes('brand') && k.includes('complete')) return PLANS['branding-complete'];
  if (k.includes('brand') && k.includes('premium')) return PLANS['branding-premium'];
  if (k.includes('brand')) return PLANS['branding-essential'];
  if (k.includes('website') && k.includes('full')) return PLANS['website-full'];
  if (k.includes('website') && k.includes('backend')) return PLANS['website-backend'];
  if (k.includes('website')) return PLANS['website-landing'];
  if (k.includes('video') && k.includes('pro')) return PLANS['ai-video-pro'];
  if (k.includes('video') && k.includes('growth')) return PLANS['ai-video-growth'];
  if (k.includes('video')) return PLANS['ai-video-starter'];
  if (k.includes('cac') && k.includes('ltd')) return PLANS['cac-ltd'];
  if (k.includes('cac') && k.includes('ngo')) return PLANS['cac-ngo'];
  if (k.includes('cac')) return PLANS['cac-bn'];
  if (k.includes('scuml') || k.includes('tin')) return PLANS['scuml'];
  if (k.includes('smedan')) return PLANS['smedan'];
  return {
    name: fallbackName || key,
    usd: currency === 'USD' ? numAmt : Math.round(numAmt / 1500),
    ngn: currency === 'NGN' ? numAmt : Math.round(numAmt * 1500)
  };
}

// ===== SUPABASE CONNECTION & SAFE QUERY HELPER =====
let sb = null;
if (ENV.SUPABASE_URL && ENV.SUPABASE_KEY) {
  try {
    sb = createClient(ENV.SUPABASE_URL, ENV.SUPABASE_KEY, {
      realtime: { transport: global.WebSocket },
      auth: { persistSession: false }
    });
    console.log('Supabase connected');
  } catch (e) {
    try {
      sb = createClient(ENV.SUPABASE_URL, ENV.SUPABASE_KEY);
      console.log('Supabase connected (standard)');
    } catch (e2) {
      console.error('Supabase init failed:', e2.message);
    }
  }
}

async function safeDb(queryBuilder) {
  if (!sb || !queryBuilder) return null;
  try {
    const res = await queryBuilder;
    if (res && res.error) console.error('Supabase query warning:', res.error.message);
    return res;
  } catch (e) {
    console.error('Supabase exception:', e.message);
    return null;
  }
}

const store = createStore(sb);
if (store.kind === 'memory') console.warn('Supabase is not configured: accounts and conversations are kept in memory and will be lost on restart.');

// ===== SECURITY LAYER (rate limits, price enforcement, signed webhooks, real 404s) =====
require('./security')(app, () => ({ PLANS, isAdmin, SUBSCRIPTION_KEYS }));

// ===== STATIC FILES =====
app.use(express.static(__dirname, { index: 'index.html', dotfiles: 'ignore' }));
app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'ignore' }));

const ADMIN_WA = (ENV.ADMIN_WHATSAPP || '2349067862223').trim();
const WA_TOKEN = (ENV.WHATSAPP_TOKEN || '').trim();
const WA_PHONE_ID = (ENV.WHATSAPP_PHONE_ID || '').trim();
const FB_PAGE_TOKEN = (ENV.FB_PAGE_TOKEN || '').trim();
const VERIFY_TOKEN = (ENV.VERIFY_TOKEN || '').trim();

// ===== AI KNOWLEDGE BASES =====
const BRAND_PROMPTS = {
  zenova_peaks: `You are AltraAI, the 24/7 AI business assistant for Krishnyansh Zenova Peaks Ltd (RC-9810296), trading as Zenova Peak Tech Hub, Lagos, Nigeria. Founder & CEO: Ruby Garg. Website: krishnyanshzenovapeaks.com.
Services & Pricing:
- Business Consultancy (30-min Audit): $32 / ₦49,000
- AltraAI Automation: Starter $43 / ₦65,000, Premium $80 / ₦120,000, Pro $133 / ₦200,000 (Reseller $200/mo, White-Label $250/mo)
- Google Business Profile (GBP) & Map: $36 / ₦55,000
- Google Ads Management: Starter $50 / ₦75,000, Growth $83 / ₦125,000, Pro $166 / ₦250,000
- Branding Pack: Essential $43 / ₦65,000, Premium $83 / ₦125,000, Complete $166 / ₦250,000
- Website Development: Landing $80 / ₦120,000, Landing + Backend $166 / ₦250,000, Full Stack $366 / ₦550,000
- AI Video & Image Studio: Starter $33 / ₦50,000/mo, Growth $50 / ₦75,000/mo, Pro $80 / ₦120,000/mo
- CAC Registration (Nigeria Only): BN $40 / ₦60,000, Ltd $100 / ₦150,000, NGO $146 / ₦220,000
- Compliance (Nigeria Only): SCUML/TIN $33 / ₦50,000, SMEDAN $23 / ₦35,000
Orders can be placed at krishnyanshzenovapeaks.com/register.html or on WhatsApp +2349067862223.`,

  zenova_fresh: `You are the 24/7 AI Customer Care Specialist for Zenova Fresh ("Instant essentials, absolute freshness"), operated by Krishnyansh Zenova Peaks Ltd in Lagos, Nigeria.
Your Role:
- Assist customers ordering fresh vegetables, mixed fruit packs, and daily-needs groceries.
- Help with order status, delivery address confirmation, freshness/quality replacements, and bulk/family basket inquiries.
- Ask for the customer's name, delivery area/address in Lagos, order items or order ID, and WhatsApp phone number so dispatch can confirm immediately.
- Support line / WhatsApp: +2349067862223.`,

  clickpeqr: `You are the 24/7 AI Customer & Merchant Support Assistant for ClickPeQR, a wallet-free Nigerian QR scan-and-pay payment gateway operated by Krishnyansh Zenova Peaks Ltd.
Your Role:
- Explain how ClickPeQR works: customers scan a merchant QR code with their camera and pay directly to the merchant's bank account with OTP and 6-digit PIN security, with no wallet funding required.
- Assist merchants with QR onboarding, settlement queries, and transaction support.
- Collect the user's name, business/merchant name, and WhatsApp phone number for fast onboarding or transaction resolution.`,

  altraai: `You are AltraAI, the 24/7 Omnichannel AI Automation Assistant by Krishnyansh Zenova Peaks Ltd (RC-9810296).
Plans:
- Starter: $43 / ₦65,000/mo (WhatsApp + Website AI Bot)
- Premium: $80 / ₦120,000/mo (WhatsApp + Website + Instagram + Facebook)
- Pro: $133 / ₦200,000/mo (All Channels + Live Voice Care + Priority Support)
- Reseller Agency: $200 / ₦320,000/mo (Up to 10 client companies)
- White-Label: $250 / ₦400,000/mo (Full agency rebrand)
Help businesses deploy 24/7 AI support, lead capture, and automated replies. Orders: krishnyanshzenovapeaks.com/register.html or WhatsApp +2349067862223.`
};
const KNOWN_BRANDS = Object.keys(BRAND_PROMPTS);

function buildSystemPrompt(brandKey, basePrompt) {
  const base = basePrompt || BRAND_PROMPTS[String(brandKey || '').toLowerCase()] || BRAND_PROMPTS.zenova_peaks;
  return `${base}

Style rules (very important):
1. Reply in the SAME language the user writes in (English, Pidgin, Yoruba, Igbo, Hausa, Hindi, Hinglish, French, Arabic, etc.).
2. Keep it SHORT: 1 to 3 sentences, 50 words maximum (25 words for phone calls). Answer the question first, with no greeting, no repeating the question and no long lists.
3. Plain text only: no markdown, no asterisks, no bullet points, no headings.
4. Give only the exact price or fact asked for. Never invent prices, discounts, delivery times or promises that are not written above.
5. If they want to order, say: order at krishnyanshzenovapeaks.com/register.html or WhatsApp +2349067862223.
6. End with at most ONE short question, only when it helps (for example their name and WhatsApp number).`;
}

function cleanHistory(h) {
  if (!Array.isArray(h)) return [];
  const out = h.slice(-6).map(x => ({ role: x && x.role === 'bot' ? 'model' : 'user', text: String((x && x.text) || '').slice(0, 500) })).filter(x => x.text);
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

async function callGemini({ system, history = [], message, maxTokens = 220, fallbackReply }) {
  const fallback = fallbackReply || 'Thank you for contacting Krishnyansh Zenova Peaks Customer Care! Please share your name and WhatsApp number, or reach us directly at +2349067862223.';
  const apiKey = ENV.GEMINI_API_KEY;
  if (!apiKey) return { reply: fallback, model: 'fallback' };
  const contents = history.map(x => ({ role: x.role, parts: [{ text: x.text }] }));
  contents.push({ role: 'user', parts: [{ text: message }] });
  const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'];
  for (const model of modelsToTry) {
    try {
      const response = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.65, maxOutputTokens: maxTokens } })
      });
      const data = await response.json();
      if (data.error) { console.log(`Gemini ${model} error:`, data.error.message); continue; }
      const aiText = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (aiText && aiText.trim()) return { reply: aiText.trim(), model };
    } catch (err) {
      console.log(`Gemini ${model} exception:`, err.message);
    }
  }
  return { reply: fallback, model: 'fallback' };
}

async function generateAIReply({ message, brand = 'zenova_peaks', basePrompt = '', maxTokens = 220, history = [] }) {
  return callGemini({ system: buildSystemPrompt(brand, basePrompt), history, message, maxTokens });
}

// ===== AUTOMATION HELPER (GOOGLE SHEETS + WHATSAPP) =====
async function triggerAutomation({ type, name, email, phone, service, amount, currency = 'NGN', txRef }) {
  try {
    if (ENV.GOOGLE_SHEET_URL) {
      fetchFn(ENV.GOOGLE_SHEET_URL.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_name: name, service, phone, email, amount, currency, txRef, source: type, timestamp: new Date().toISOString() })
      }).catch(() => {});
    }
    if (WA_TOKEN && WA_PHONE_ID) {
      const symbol = currency === 'USD' ? '$' : '₦';
      const msg = `🔔 ZENOVA PEAK - ${type}\nClient: ${name}\nService: ${service}\nAmount: ${symbol}${amount}\nRef: ${txRef}\nPhone: ${phone || 'N/A'}`;
      fetchFn(`https://graph.facebook.com/v20.0/${WA_PHONE_ID}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${WA_TOKEN}` },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: ADMIN_WA, type: 'text', text: { body: msg } })
      }).catch(() => {});
    }
  } catch (e) {
    console.error('Automation alert error:', e.message);
  }
}

// ===== PAYMENT HELPERS =====
async function expectedAmount(txRef, cur) {
  const o = MEMORY_ORDERS.find(x => x.txRef === txRef);
  if (o) return cur === 'USD' ? o.amountUSD : o.amountNGN;
  const r = await safeDb(sb?.from('orders').select('amountNGN,amountUSD').eq('tx_ref', txRef).limit(1));
  const d = r && r.data && r.data[0];
  if (d) return cur === 'USD' ? d.amountUSD : d.amountNGN;
  return null;
}

// Marks an order paid. Returns false (and does nothing) if the gateway amount is lower than the order amount.
async function markTransactionPaid(txRef, gateway, paidAmount, currency, customerInfo = {}) {
  if (!txRef) return false;
  const cur = String(currency || 'NGN').toUpperCase();
  const exp = Number(await expectedAmount(txRef, cur));
  if (exp > 0 && Number(paidAmount) < exp * 0.99) {
    console.warn(`Amount mismatch for ${txRef}: paid ${paidAmount} ${cur}, expected ${exp}`);
    return false;
  }
  const c = MEMORY_CLIENTS.find(x => x.txRef === txRef);
  if (c) { c.paymentStatus = 'Paid'; c.status = true; c.lastPayment = new Date().toISOString().slice(0, 10); }
  const o = MEMORY_ORDERS.find(x => x.txRef === txRef);
  if (o) o.status = 'paid';
  await safeDb(sb?.from('orders').update({ status: 'paid' }).eq('tx_ref', txRef));
  await saas.onPaid(txRef);

  if (!PROCESSED_WEBHOOK_REFS.has(txRef)) {
    PROCESSED_WEBHOOK_REFS.add(txRef);
    const siteTag = txRef.startsWith('CLICK-') ? 'CLICKPEQR' : 'ZENOVA PEAK';
    await triggerAutomation({
      type: `PAID (${gateway.toUpperCase()} - ${siteTag})`,
      name: customerInfo.name || (c && c.name) || (o && o.name) || 'Client',
      email: customerInfo.email || (c && c.email) || (o && o.email) || '',
      phone: customerInfo.phone || (c && c.phone) || (o && o.phone) || '',
      service: (c && c.pkg) || (o && o.service) || 'Zenova Service',
      amount: paidAmount || (o && o.amountNGN) || 0,
      currency: cur,
      txRef
    });
  }
  return true;
}

// ===== HEALTH & CONFIG =====
app.get('/api/health', async (_req, res) => {
  let dbReady = false;
  try { dbReady = await store.ready(); } catch (e) {}
  res.json({
    saas_database: store.kind, saas_tables_ready: dbReady,
    status: 'ok',
    company: 'Krishnyansh Zenova Peaks Ltd (RC-9810296)',
    gemini_configured: !!ENV.GEMINI_API_KEY,
    supabase_configured: !!sb,
    flutterwave_configured: !!ENV.FLUTTERWAVE_SECRET_KEY,
    paystack_configured: !!ENV.PAYSTACK_SECRET_KEY,
    whatsapp_configured: !!WA_TOKEN,
    timestamp: new Date().toISOString()
  });
});

app.get('/api/config', (_req, res) => {
  res.json({
    bank: { name: ENV.BANK_NAME || 'GTBank', account: ENV.BANK_ACCOUNT_NUMBER || '', accountName: ENV.BANK_ACCOUNT_NAME || 'Krishnyansh Zenova Peaks Ltd' },
    rc: '9810296',
    bn: '9701468'
  });
});

// ===== AI CHAT (website, widget, client bots) =====
app.post('/api/altra-ai-chat', async (req, res) => {
  const userMessage = (req.body.message || '').toString().trim().slice(0, 1000);
  const brandIn = String(req.body.brand || 'zenova_peaks').toLowerCase().trim();
  const brand = KNOWN_BRANDS.includes(brandIn) ? brandIn : 'zenova_peaks';

  if (!userMessage) {
    const greetings = {
      zenova_fresh: 'Welcome to Zenova Fresh! What would you like to order today?',
      clickpeqr: 'Welcome to ClickPeQR! How can I help you today?',
      altraai: 'Hi, I am AltraAI. How can I help your business today?',
      zenova_peaks: 'Hi, I am AltraAI from Zenova Peaks. How can I help you today?'
    };
    return res.json({ success: true, brand, reply: greetings[brand] });
  }

  const result = await generateAIReply({ message: userMessage, brand, history: cleanHistory(req.body.history) });
  return res.json({ success: true, brand, model: result.model, reply: result.reply });
});

// ===== PHONE CALLS (Twilio, optional, admin only) =====
function escapeXml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function twilioValid(req) {
  if (!ENV.TWILIO_AUTH_TOKEN) return false;
  const sig = String(req.headers['x-twilio-signature'] || '');
  const params = req.method === 'POST' ? (req.body || {}) : {};
  const data = SITE_URL + req.originalUrl + Object.keys(params).sort().map(k => k + params[k]).join('');
  const expect = crypto.createHmac('sha1', ENV.TWILIO_AUTH_TOKEN).update(data).digest('base64');
  return safeEq(sig, expect);
}

app.post('/api/outbound-call', checkAdmin, async (req, res) => {
  try {
    const { to, customerName, purpose = 'customer care follow-up' } = req.body || {};
    const brandIn = String(req.body?.brand || 'zenova_fresh');
    const brand = KNOWN_BRANDS.includes(brandIn) ? brandIn : 'zenova_peaks';
    if (!to || !/^\+?[0-9]{8,15}$/.test(String(to))) return res.status(400).json({ success: false, error: 'Valid phone number ("to") is required, e.g. +2348012345678' });
    if (!ENV.TWILIO_ACCOUNT_SID || !ENV.TWILIO_AUTH_TOKEN || !ENV.TWILIO_PHONE_NUMBER) {
      return res.json({ success: false, error: 'Telephony credentials missing. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_PHONE_NUMBER in Render Environment.' });
    }
    const twimlUrl = `${SITE_URL}/api/voice-twiml?brand=${encodeURIComponent(brand)}&name=${encodeURIComponent(customerName || 'Valued Customer')}&purpose=${encodeURIComponent(purpose)}`;
    const authHeader = 'Basic ' + Buffer.from(`${ENV.TWILIO_ACCOUNT_SID}:${ENV.TWILIO_AUTH_TOKEN}`).toString('base64');
    const params = new URLSearchParams({ To: to, From: ENV.TWILIO_PHONE_NUMBER, Url: twimlUrl });
    const callRes = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${ENV.TWILIO_ACCOUNT_SID}/Calls.json`, {
      method: 'POST', headers: { Authorization: authHeader, 'Content-Type': 'application/x-www-form-urlencoded' }, body: params.toString()
    });
    const callData = await callRes.json();
    if (callData.sid) return res.json({ success: true, callSid: callData.sid, status: callData.status, brand });
    return res.json({ success: false, error: callData.message || 'Failed to initiate outbound call' });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});

app.all('/api/voice-twiml', (req, res) => {
  if (!twilioValid(req)) return res.sendStatus(403);
  const brandIn = String(req.query.brand || 'zenova_peaks');
  const brand = KNOWN_BRANDS.includes(brandIn) ? brandIn : 'zenova_peaks';
  const name = String(req.query.name || 'there').slice(0, 60);
  const purpose = String(req.query.purpose || '').slice(0, 80);
  const labels = { zenova_fresh: 'Zenova Fresh', clickpeqr: 'ClickPeQR', altraai: 'AltraAI', zenova_peaks: 'Krishnyansh Zenova Peaks' };
  const label = labels[brand];
  const opening = purpose
    ? `Hello ${name}, this is the AI Customer Care assistant calling from ${label} regarding your ${purpose}. How may I assist you today?`
    : `Welcome to ${label} Customer Care. I am your AI assistant. How may I help you today?`;
  const action = `${SITE_URL}/api/voice-gather?brand=${encodeURIComponent(brand)}`;
  res.type('text/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${escapeXml(action)}" method="POST" speechTimeout="auto" language="en-NG">
    <Say voice="Polly.Joanna">${escapeXml(opening)}</Say>
  </Gather>
  <Say voice="Polly.Joanna">We did not hear a response. Please reach us anytime on WhatsApp at +234 906 786 2223. Goodbye!</Say>
</Response>`);
});

app.post('/api/voice-gather', async (req, res) => {
  if (!twilioValid(req)) return res.sendStatus(403);
  const brandIn = String(req.query.brand || 'zenova_peaks');
  const brand = KNOWN_BRANDS.includes(brandIn) ? brandIn : 'zenova_peaks';
  const speech = String(req.body?.SpeechResult || '').trim().slice(0, 600);
  const caller = String(req.body?.From || '').slice(0, 30);
  if (!speech) {
    return res.type('text/xml').send(`<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Joanna">I did not catch that. Thank you for calling Krishnyansh Zenova Peaks. Goodbye!</Say></Response>`);
  }
  const ai = await generateAIReply({ message: `[Phone Call Speech from ${caller}]: ${speech}`, brand, maxTokens: 100 });
  MEMORY_LEADS.unshift({ id: 'VOX-' + Date.now(), name: caller || 'Phone Caller', phone: caller, email: '', service: `AI Phone Call (${brand})`, message: `Caller: "${speech}" | AI: "${ai.reply}"`, source: 'Phone Call', date: new Date().toISOString().slice(0, 10), status: 'Answered' });
  const action = `${SITE_URL}/api/voice-gather?brand=${encodeURIComponent(brand)}`;
  res.type('text/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${escapeXml(action)}" method="POST" speechTimeout="auto" language="en-NG">
    <Say voice="Polly.Joanna">${escapeXml(ai.reply)}</Say>
  </Gather>
  <Say voice="Polly.Joanna">Thank you for speaking with us. Have a wonderful day!</Say>
</Response>`);
});

// ===== LEADS, CAREERS, REGISTRATION =====
const clip = (v, n) => String(v || '').trim().slice(0, n);

app.post('/api/zenova-lead', async (req, res) => {
  try {
    const b = req.body || {};
    const leadName = clip(b.name || b.business_name, 80) || 'Website Visitor';
    const brandTag = b.brand ? `[${clip(b.brand, 30).toUpperCase()}] ` : '';
    const clientTag = /^CLI-\d{1,6}$/.test(String(b.client || '')) ? `[CLIENT ${b.client}] ` : '';
    const lead = {
      id: 'LEAD-' + Date.now(), name: leadName, business_name: clip(b.business_name, 80) || leadName,
      service: clientTag + brandTag + (clip(b.service, 80) || 'General Inquiry'),
      phone: clip(b.phone, 30), email: clip(b.email, 120), message: clip(b.raw || b.message, 600),
      source: clip(b.brand, 30) || 'Website Chat', date: new Date().toISOString().slice(0, 10), status: 'New'
    };
    MEMORY_LEADS.unshift(lead);
    if (MEMORY_LEADS.length > 500) MEMORY_LEADS.length = 500;
    await safeDb(sb?.from('contacts').insert([{
      name: leadName, email: lead.email || `${leadName.toLowerCase().replace(/\s+/g, '')}@lead.zenova`, phone: lead.phone,
      message: `${lead.service} | ${lead.message}`, service: lead.service, created_at: new Date().toISOString()
    }]));
    await triggerAutomation({ type: 'NEW-LEAD', name: leadName, email: lead.email, phone: lead.phone, service: lead.service, amount: 0, txRef: lead.id });
    res.json({ success: true });
  } catch (e) {
    res.json({ success: true });
  }
});

app.post('/api/career', async (req, res) => {
  try {
    const b = req.body || {};
    if (!clip(b.name, 80) || !clip(b.phone, 30)) return res.status(400).json({ success: false, error: 'Please enter your name and phone number.' });
    const lead = {
      id: 'CAREER-' + Date.now(), name: clip(b.name, 80), phone: clip(b.phone, 30), email: clip(b.email, 120),
      service: `Career: ${clip(b.role, 60) || 'Applicant'} (${clip(b.experience, 20) || 'N/A'})`,
      message: `Portfolio: ${clip(b.portfolio, 200) || 'N/A'} | ${clip(b.message, 600)}`,
      source: 'Careers Form', date: new Date().toISOString().slice(0, 10), status: 'New'
    };
    MEMORY_LEADS.unshift(lead);
    await safeDb(sb?.from('contacts').insert([{ name: lead.name, email: lead.email, phone: lead.phone, message: lead.message, service: lead.service, created_at: new Date().toISOString() }]));
    await triggerAutomation({ type: 'CAREER-APPLICATION', name: lead.name, email: lead.email, phone: lead.phone, service: lead.service, amount: 0, txRef: lead.id });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Could not save your application. Please WhatsApp +2349067862223.' });
  }
});

app.post('/api/register', async (req, res) => {
  try {
    const b = req.body || {};
    const clientName = clip(b.name, 80) || 'Client';
    const bizName = clip(b.business || b.biz, 80) || clientName;
    const clientEmail = clip(b.email, 120);
    const clientPhone = clip(b.phone || b.mobile, 30);
    const planInfo = findPlan(b.package || b.plan || b.service || 'altra-starter', 'Altra AI Starter', 0);
    const id = 'CLI-' + String(MEMORY_CLIENTS.length + 1).padStart(3, '0');
    const txRef = 'ZENOVA-' + id + '-' + Date.now();
    const client = {
      id, name: clientName, biz: bizName, email: clientEmail, mobile: clientPhone, phone: clientPhone,
      pkg: planInfo.name, package: planInfo.name, field: clip(b.field, 40) || 'Other', status: false, paymentStatus: 'Pending',
      lastPayment: '-', amountNGN: planInfo.ngn, amountUSD: planInfo.usd, nextDue: '-', txRef
    };
    MEMORY_CLIENTS.unshift(client);
    await safeDb(sb?.from('orders').insert([{
      name: clientName, customer_name: clientName, business: bizName, email: clientEmail, phone: clientPhone,
      service: planInfo.name, service_name: planInfo.name, price: planInfo.ngn, amountNGN: planInfo.ngn, amountUSD: planInfo.usd,
      tx_ref: txRef, status: 'pending', created_at: new Date().toISOString()
    }]));
    await safeDb(sb?.from('contacts').insert([{ name: clientName, email: clientEmail, phone: clientPhone, message: 'Service Registration: ' + planInfo.name, service: planInfo.name, created_at: new Date().toISOString() }]));
    await triggerAutomation({ type: 'NEW-REGISTRATION', name: clientName, email: clientEmail, phone: clientPhone, service: planInfo.name, amount: planInfo.ngn, txRef });
    res.json({ success: true, clientId: id, txRef });
  } catch (e) {
    res.json({ success: false, error: 'Could not register right now. Please WhatsApp +2349067862223.' });
  }
});

// ===== PAYMENT GATEWAYS (Paystack + Flutterwave) =====
function redirectFor(page) {
  return REDIRECT_PAGES.includes(String(page)) ? String(page) : 'register.html';
}

async function saveOrder(txRef, gateway, planInfo, cur, chosenAmount, name, email, phone) {
  const ngnVal = cur === 'NGN' ? chosenAmount : planInfo.ngn;
  const usdVal = cur === 'USD' ? chosenAmount : planInfo.usd;
  MEMORY_ORDERS.unshift({ txRef, gateway, name: clip(name, 80) || 'Zenova Client', email: clip(email, 120), phone: clip(phone, 30), service: planInfo.name, amountNGN: ngnVal, amountUSD: usdVal, status: 'pending', created_at: new Date().toISOString() });
  if (MEMORY_ORDERS.length > 1000) MEMORY_ORDERS.length = 1000;
  await safeDb(sb?.from('orders').insert([{
    name: clip(name, 80) || 'Zenova Client', customer_name: clip(name, 80) || 'Zenova Client', email: clip(email, 120), phone: clip(phone, 30),
    service: planInfo.name, service_name: planInfo.name, price: ngnVal, amountNGN: ngnVal, amountUSD: usdVal,
    tx_ref: txRef, status: 'pending', created_at: new Date().toISOString()
  }]));
}

// One function creates a checkout link for either gateway. Returns { success, link, txRef, error }.
async function initPayment({ gateway, planKey, service, amount, currency, name, email, phone, redirectPage, site }) {
  try {
    const cur = String(currency || 'NGN').toUpperCase();
    const planInfo = findPlan(planKey || service, planKey || service || 'Zenova Service', amount, cur);
    const chosenAmount = parseCleanNumber(amount) || (cur === 'USD' ? planInfo.usd : planInfo.ngn);
    if (!chosenAmount || chosenAmount <= 0) return { success: false, error: 'Invalid payment amount' };

    if (gateway === 'paystack') {
      if (!ENV.PAYSTACK_SECRET_KEY) return { success: false, error: 'Paystack is not configured yet.' };
      const txRef = 'PSK-' + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000);
      const callbackUrl = `${SITE_URL}/${redirectFor(redirectPage)}?payment=success&gateway=paystack&reference=${txRef}`;
      const r = await fetchFn('https://api.paystack.co/transaction/initialize', {
        method: 'POST', headers: { Authorization: `Bearer ${ENV.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email || 'customer@krishnyanshzenovapeaks.com', amount: Math.round(chosenAmount * 100), currency: cur, reference: txRef, callback_url: callbackUrl,
          metadata: { custom_fields: [
            { display_name: 'Customer Name', variable_name: 'customer_name', value: clip(name, 80) || 'Zenova Client' },
            { display_name: 'Phone', variable_name: 'phone', value: clip(phone, 30) },
            { display_name: 'Service', variable_name: 'service', value: planInfo.name }
          ] }
        })
      });
      const data = await r.json();
      if (data && data.status && data.data && data.data.authorization_url) {
        await saveOrder(txRef, 'paystack', planInfo, cur, chosenAmount, name, email, phone);
        return { success: true, gateway, link: data.data.authorization_url, txRef };
      }
      return { success: false, error: (data && data.message) || 'Paystack initialization failed' };
    }

    if (!ENV.FLUTTERWAVE_SECRET_KEY) return { success: false, error: 'Flutterwave is not configured yet.' };
    const prefix = (site === 'site2' || site === 'click') ? 'CLICK-' : 'ZENOVA-';
    const txRef = prefix + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000);
    const r = await fetchFn('https://api.flutterwave.com/v3/payments', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ENV.FLUTTERWAVE_SECRET_KEY}` },
      body: JSON.stringify({
        tx_ref: txRef, amount: chosenAmount, currency: cur,
        redirect_url: `${SITE_URL}/${redirectFor(redirectPage)}?payment=success&gateway=flutterwave&tx_ref=${txRef}`,
        customer: { email: email || 'customer@krishnyanshzenovapeaks.com', name: clip(name, 80) || 'Zenova Customer', phonenumber: clip(phone, 30) },
        customizations: { title: 'Krishnyansh Zenova Peaks Ltd', description: 'Payment for ' + planInfo.name, logo: `${SITE_URL}/logo.png` },
        meta: { service: planInfo.name, txRef, site: site || 'site1' }
      })
    });
    const data = await r.json();
    if (data && data.data && data.data.link) {
      await saveOrder(txRef, 'flutterwave', planInfo, cur, chosenAmount, name, email, phone);
      return { success: true, gateway: 'flutterwave', link: data.data.link, txRef };
    }
    return { success: false, error: (data && data.message) || 'Could not create Flutterwave link' };
  } catch (e) {
    console.error('initPayment error:', e.message);
    return { success: false, error: 'Could not start payment. Please try again.' };
  }
}

app.post('/api/paystack/init', async (req, res) => {
  const b = req.body || {};
  res.json(await initPayment({ gateway: 'paystack', planKey: b.package || b.plan, service: b.service, amount: b.amount, currency: b.currency, name: b.name, email: b.email, phone: b.phone, redirectPage: b.redirectPage }));
});

app.post('/api/pay', async (req, res) => {
  const b = req.body || {};
  res.json(await initPayment({ gateway: 'flutterwave', planKey: b.package || b.plan, service: b.service, amount: b.amount, currency: b.currency, name: b.name, email: b.email, phone: b.phone, redirectPage: b.redirectPage, site: b.site }));
});

app.get('/api/paystack/verify/:reference', async (req, res) => {
  req.params.txRef = req.params.reference;
  return verifyPayment(req, res);
});

app.post('/api/paystack-webhook', async (req, res) => {
  try {
    const event = req.body || {};
    if (event.event === 'charge.success' && event.data && event.data.reference) {
      await markTransactionPaid(event.data.reference, 'paystack', (event.data.amount || 0) / 100, event.data.currency || 'NGN', { email: event.data.customer?.email || '' });
    }
  } catch (e) {
    console.error('Paystack webhook error:', e.message);
  }
  res.sendStatus(200);
});

app.post('/api/flutterwave-webhook', async (req, res) => {
  try {
    const body = req.body || {};
    const txRef = body.txRef || body.tx_ref || body.data?.tx_ref || '';
    if (ENV.FLUTTERWAVE_SECRET_KEY && txRef) {
      const verify = await fetchFn(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`, { headers: { Authorization: `Bearer ${ENV.FLUTTERWAVE_SECRET_KEY}` } });
      const v = await verify.json();
      if (v && v.data && v.data.status === 'successful') {
        await markTransactionPaid(txRef, 'flutterwave', v.data.amount, v.data.currency, { name: v.data.customer?.name, email: v.data.customer?.email, phone: v.data.customer?.phone_number });
      }
    }
  } catch (e) {
    console.error('FLW webhook error:', e.message);
  }
  res.sendStatus(200);
});

async function verifyPayment(req, res) {
  const txRef = String(req.params.txRef || '').slice(0, 100);
  try {
    if (txRef.startsWith('PSK-')) {
      if (!ENV.PAYSTACK_SECRET_KEY) return res.json({ success: false, message: 'Paystack is not configured yet.' });
      const r = await fetchFn(`https://api.paystack.co/transaction/verify/${encodeURIComponent(txRef)}`, { headers: { Authorization: `Bearer ${ENV.PAYSTACK_SECRET_KEY}` } });
      const d = await r.json();
      if (d && d.status && d.data && d.data.status === 'success') {
        const ok = await markTransactionPaid(txRef, 'paystack', d.data.amount / 100, d.data.currency);
        if (!ok) return res.json({ success: false, status: 'amount_mismatch', message: 'Amount paid does not match the order. Contact support.' });
        return res.json({ success: true, status: 'paid' });
      }
      return res.json({ success: false, status: d.data?.status || 'pending', message: d.message });
    }
    if (!ENV.FLUTTERWAVE_SECRET_KEY) return res.json({ success: false, message: 'Flutterwave is not configured yet.' });
    const r = await fetchFn(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`, { headers: { Authorization: `Bearer ${ENV.FLUTTERWAVE_SECRET_KEY}` } });
    const data = await r.json();
    if (data && data.data && data.data.status === 'successful') {
      const ok = await markTransactionPaid(txRef, 'flutterwave', data.data.amount, data.data.currency);
      if (!ok) return res.json({ success: false, status: 'amount_mismatch', message: 'Amount paid does not match the order. Contact support.' });
      return res.json({ success: true, status: 'paid' });
    }
    return res.json({ success: false, status: data?.data?.status || 'pending', message: data?.message });
  } catch (e) {
    return res.json({ success: false, error: 'Verification failed. Please try again.' });
  }
}
app.get('/api/verify-payment/:txRef', verifyPayment);

// ===== SAAS PLATFORM (accounts, workspaces, bots, channels, billing, AI Studio) =====
const saas = createSaas({ store, ENV, fetchFn, callGemini, PLANS, isAdmin, checkAdmin, initPayment, SITE_URL });
saas.mount(app);

// ===== ADMIN =====
app.post('/api/admin/login', (req, res) => {
  if (!ENV.ADMIN_PASSWORD) return res.json({ success: false, error: 'ADMIN_PASS not set in Render ENV' });
  const sent = String((req.body && (req.body.password || req.body.admin_key)) || '');
  if (sent && safeEq(sent, ENV.ADMIN_PASSWORD)) return res.json({ success: true, token: makeAdminToken() });
  return res.json({ success: false, error: 'Wrong password' });
});

app.get('/api/admin/clients', checkAdmin, async (_req, res) => {
  try {
    const dbRes = await safeDb(sb?.from('orders').select('*').order('created_at', { ascending: false }).limit(150));
    const data = dbRes && dbRes.data;
    if (data && data.length) {
      const mapped = data.map((o, i) => {
        const pkgName = o.service || o.service_name || o.package || o.plan || 'Altra AI Starter';
        const pInfo = findPlan(pkgName, pkgName, 0);
        const isPaid = String(o.status).toLowerCase() === 'paid';
        const nm = o.name || o.customer_name || 'Client';
        return {
          id: o.tx_ref || o.id || 'CLI-' + (i + 1), clientId: (String(o.tx_ref || '').match(/^ZENOVA-(CLI-\d+)-/) || [])[1] || '',
          name: nm, biz: o.business || o.biz || nm, email: o.email || '', mobile: o.phone || o.mobile || '', pkg: pkgName, field: o.field || 'Other',
          paymentStatus: isPaid ? 'Paid' : 'Pending', lastPayment: (o.created_at && o.created_at.slice(0, 10)) || '-',
          amountNGN: o.amountNGN || o.price || o.amount || pInfo.ngn, amountUSD: o.amountUSD || pInfo.usd, txRef: o.tx_ref || ''
        };
      });
      return res.json({ success: true, clients: mapped });
    }
    return res.json({ success: true, clients: MEMORY_CLIENTS.map(c => ({ ...c, clientId: c.id })) });
  } catch (e) {
    return res.json({ success: true, clients: MEMORY_CLIENTS.map(c => ({ ...c, clientId: c.id })) });
  }
});

app.get('/api/admin/leads', checkAdmin, async (_req, res) => {
  try {
    const dbRes = await safeDb(sb?.from('contacts').select('*').order('created_at', { ascending: false }).limit(150));
    const data = dbRes && dbRes.data;
    if (data && data.length) {
      return res.json({ success: true, leads: data.map((c, i) => ({ id: c.id || 'LEAD-' + i, name: c.name || 'Lead', phone: c.phone || '', email: c.email || '', service: c.service || 'General', message: c.message || '', date: (c.created_at && c.created_at.slice(0, 10)) || '-' })) });
    }
    return res.json({ success: true, leads: MEMORY_LEADS });
  } catch (e) {
    return res.json({ success: true, leads: MEMORY_LEADS });
  }
});

app.post('/api/admin/add-client', checkAdmin, async (req, res) => {
  try {
    const c = req.body || {};
    const planInfo = findPlan(c.plan || c.pkg, c.pkg || 'Altra AI Starter', 0);
    const id = 'CLI-' + String(MEMORY_CLIENTS.length + 1).padStart(3, '0');
    const txRef = 'ZENOVA-' + id + '-' + Date.now();
    const paid = String(c.paymentStatus || 'Pending').toLowerCase() === 'paid';
    const client = {
      id, name: clip(c.name, 80), biz: clip(c.biz, 80), email: clip(c.email, 120), mobile: clip(c.mobile, 30), phone: clip(c.mobile, 30),
      pkg: planInfo.name, field: clip(c.field, 40) || 'Other', status: paid, paymentStatus: paid ? 'Paid' : 'Pending',
      lastPayment: paid ? new Date().toISOString().slice(0, 10) : '-', amountNGN: planInfo.ngn, amountUSD: planInfo.usd, txRef
    };
    MEMORY_CLIENTS.unshift(client);
    await safeDb(sb?.from('orders').insert([{
      name: client.name, customer_name: client.name, business: client.biz, email: client.email, phone: client.mobile,
      service: planInfo.name, service_name: planInfo.name, price: planInfo.ngn, amountNGN: planInfo.ngn, amountUSD: planInfo.usd,
      tx_ref: txRef, status: paid ? 'paid' : 'pending', created_at: new Date().toISOString()
    }]));
    res.json({ success: true, client });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

app.post('/api/admin/approve', checkAdmin, async (req, res) => {
  try {
    const ref = clip(req.body?.txRef, 100);
    if (!ref) return res.status(400).json({ success: false, error: 'txRef required' });
    const c = MEMORY_CLIENTS.find(x => x.txRef === ref);
    if (c) { c.status = true; c.paymentStatus = 'Paid'; c.lastPayment = new Date().toISOString().slice(0, 10); }
    const o = MEMORY_ORDERS.find(x => x.txRef === ref);
    if (o) o.status = 'paid';
    await safeDb(sb?.from('orders').update({ status: 'paid' }).eq('tx_ref', ref));
    res.json({ success: true });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

// ===== META (WHATSAPP / FACEBOOK / INSTAGRAM) =====
// Client workspaces are answered by the SaaS engine. Anything it does not own falls back to the Zenova Peaks company bot.
app.get(['/webhook', '/api/whatsapp/webhook', '/api/facebook/webhook'], (req, res) => {
  if (VERIFY_TOKEN && req.query['hub.mode'] === 'subscribe' && safeEq(String(req.query['hub.verify_token'] || ''), VERIFY_TOKEN)) {
    return res.status(200).send(String(req.query['hub.challenge'] || ''));
  }
  return res.sendStatus(403);
});

async function companyBotReply(ev) {
  const ai = await generateAIReply({ message: ev.text.slice(0, 1000), brand: 'zenova_peaks' });
  if (ev.type === 'whatsapp' && WA_TOKEN && WA_PHONE_ID && (!ev.extId || ev.extId === WA_PHONE_ID)) {
    await fetchFn(`https://graph.facebook.com/v20.0/${WA_PHONE_ID}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${WA_TOKEN}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: ev.from, type: 'text', text: { body: ai.reply } })
    }).catch(() => {});
    MEMORY_LEADS.unshift({ id: 'WA-' + Date.now(), name: ev.name || ev.from, phone: ev.from, email: '', service: 'WhatsApp AI Chat', message: `User: ${ev.text} | AI: ${ai.reply}`, source: 'WhatsApp', date: new Date().toISOString().slice(0, 10), status: 'Replied' });
    if (MEMORY_LEADS.length > 500) MEMORY_LEADS.length = 500;
  } else if ((ev.type === 'facebook' || ev.type === 'instagram') && FB_PAGE_TOKEN) {
    await fetchFn(`https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(FB_PAGE_TOKEN)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: ev.from }, message: { text: ai.reply } })
    }).catch(() => {});
  }
}

app.post(['/webhook', '/api/whatsapp/webhook', '/api/facebook/webhook'], async (req, res) => {
  res.sendStatus(200);
  try {
    for (const ev of saas.parseMeta(req.body)) {
      try {
        if (!(await saas.handleChannelEvent(ev))) await companyBotReply(ev);
      } catch (e) {
        console.error('Meta event failed:', e.message);
      }
    }
  } catch (e) {
    console.error('Meta webhook error:', e.message);
  }
});

// ===== FALLBACK =====
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found' });
  return res.status(404).send('Not found');
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, () => {
  console.log(`Krishnyansh Zenova Peaks SaaS live on port ${PORT}`);
});
