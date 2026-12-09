const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

// ===== ENVIRONMENT NORMALIZATION =====
const ENV = process.env;
ENV.META_API_KEY = (ENV.META_API_KEY || ENV.MODEL_API_KEY || '').trim();
ENV.MODEL_API_KEY = (ENV.MODEL_API_KEY || ENV.META_API_KEY || '').trim();
ENV.GEMINI_API_KEY = (ENV.GEMINI_API_KEY || ENV.GEMINI_KEY || '').trim();
ENV.SUPABASE_URL = (ENV.SUPABASE_URL || ENV.SUPA_BASE_URL || '').trim();
ENV.SUPABASE_KEY = (ENV.SUPABASE_KEY || ENV.SUPA_BASE_KEY || ENV.SUPABASE_ANON_KEY || '').trim();
ENV.SITE_URL = (ENV.SITE_URL || 'https://www.krishnyanshzenovapeaks.com').trim();
ENV.FLUTTERWAVE_SECRET_KEY = (ENV.FLUTTERWAVE_SECRET_KEY || ENV.FLW_SECRET || '').trim();
ENV.FLUTTERWAVE_PUBLIC_KEY = (ENV.FLUTTERWAVE_PUBLIC_KEY || ENV.FLW_PUBLIC_KEY || '').trim();
ENV.PAYSTACK_SECRET_KEY = (ENV.PAYSTACK_SECRET_KEY || ENV.PAYSTACK_SECRET || '').trim();
ENV.PAYSTACK_PUBLIC_KEY = (ENV.PAYSTACK_PUBLIC_KEY || ENV.PAYSTACK_PUBLIC || '').trim();
ENV.ADMIN_PASSWORD = (ENV.ADMIN_PASS || ENV.ADMIN_PASSWORD || '').trim();

// Optional Telephony (Twilio / SIP Voice) for Outbound & Inbound Phone Calls
ENV.TWILIO_ACCOUNT_SID = (ENV.TWILIO_ACCOUNT_SID || '').trim();
ENV.TWILIO_AUTH_TOKEN = (ENV.TWILIO_AUTH_TOKEN || '').trim();
ENV.TWILIO_PHONE_NUMBER = (ENV.TWILIO_PHONE_NUMBER || '').trim();

try {
  const WebSocket = require('ws');
  global.WebSocket = WebSocket;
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

const app = express();
app.use(cors({ origin: '*' }));

// Capture raw body for Paystack HMAC signature verification
app.use(express.json({
  limit: '10mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true }));

// ===== IN-MEMORY FALLBACK STORES =====
let MEMORY_CLIENTS = [];
let MEMORY_LEADS = [];
let MEMORY_ORDERS = [];
let PROCESSED_WEBHOOK_REFS = new Set();

// ===== MULTI-BRAND AI KNOWLEDGE BASES =====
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
- Compliance (Nigeria Only): SCUML/TIN $33 / ₦50,000, SMEDAN $23 / ₦35,000`,

  zenova_fresh: `You are the 24/7 AI Customer Care Specialist for Zenova Fresh ("Instant essentials, absolute freshness"), operated by Krishnyansh Zenova Peaks Ltd in Lagos, Nigeria.
Your Role:
- Assist customers ordering fresh vegetables, mixed fruit packs, and daily-needs groceries.
- Help with order status, delivery address confirmation, freshness/quality replacements, and bulk/family basket inquiries.
- Ask for the customer's name, delivery area/address in Lagos, order items or order ID, and WhatsApp phone number so dispatch can confirm immediately.
- Support line / WhatsApp: +2349067862223.`,

  clickpeqr: `You are the 24/7 AI Customer & Merchant Support Assistant for ClickPeQR, a wallet-free Nigerian QR scan-and-pay payment gateway operated by Krishnyansh Zenova Peaks Ltd.
Your Role:
- Explain how ClickPeQR works: customers scan a merchant QR code with their camera and pay directly to the merchant's bank account with OTP and 6-digit PIN security—no wallet funding required.
- Assist merchants with QR onboarding, settlement queries, and transaction support.
- Collect the user's name, business/merchant name, and WhatsApp phone number for fast onboarding or transaction resolution.`,

  altraai: `You are AltraAI, the 24/7 Omnichannel AI Automation Assistant by Krishnyansh Zenova Peaks Ltd (RC-9810296).
Plans:
- Starter: $43 / ₦65,000/mo (WhatsApp + Website AI Bot)
- Premium: $80 / ₦120,000/mo (WhatsApp + Website + Instagram + Facebook)
- Pro: $133 / ₦200,000/mo (All Channels + Live Voice Care + Priority Support)
- Reseller Agency: $200 / ₦320,000/mo (Up to 10 client companies)
- White-Label: $250 / ₦400,000/mo (Full agency rebrand)
Help businesses deploy 24/7 AI support, lead capture, and automated replies.`
};

function buildBrandSystemPrompt(brandKey = 'zenova_peaks', customInstruction = '') {
  if (customInstruction) return customInstruction;
  const key = String(brandKey || 'zenova_peaks').toLowerCase().trim();
  const base = BRAND_PROMPTS[key] || BRAND_PROMPTS.zenova_peaks;
  return `${base}

Rules:
1. Detect the exact language the user writes or speaks in (English, Nigerian Pidgin, Yoruba, Igbo, Hausa, Hindi, Hinglish, French, Arabic, Spanish, etc.) and reply in that SAME language.
2. Be warm, polite, clear, and concise (under 150 words for chat; under 45 words for phone voice calls).
3. Collect their name and WhatsApp/phone number if they want follow-up or order/service action, and end with one helpful question.`;
}

// ===== SHARED GEMINI AI GENERATOR =====
async function generateAIReply({ message, brand = 'zenova_peaks', customInstruction = '', maxTokens = 650 }) {
  const apiKey = ENV.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      reply: 'AI Customer Care is online, but GEMINI_API_KEY is not configured yet. Please contact +2349067862223.',
      model: 'fallback'
    };
  }

  const systemPrompt = buildBrandSystemPrompt(brand, customInstruction);
  const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'];

  for (const model of modelsToTry) {
    try {
      const response = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: message }] }],
            generationConfig: { temperature: 0.65, maxOutputTokens: maxTokens }
          })
        }
      );
      const data = await response.json();
      if (data.error) {
        console.log(`Gemini ${model} error:`, data.error.message);
        continue;
      }
      const aiText = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (aiText && aiText.trim()) {
        return { reply: aiText.trim(), model };
      }
    } catch (err) {
      console.log(`Gemini ${model} exception:`, err.message);
    }
  }

  return {
    reply: 'Thank you for contacting Krishnyansh Zenova Peaks Customer Care! Please share your name and WhatsApp number, or reach us directly at +2349067862223.',
    model: 'fallback'
  };
}

// ===== SERVICE CATALOG =====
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

function parseCleanNumber(val) {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  return Number(String(val).replace(/[^0-9.]/g, '')) || 0;
}

function findPlan(key, fallbackName, fallbackAmount, currency = 'NGN') {
  const numAmt = parseCleanNumber(fallbackAmount);
  if (!key) {
    return {
      name: fallbackName || 'Zenova Service',
      usd: currency === 'USD' ? numAmt : 0,
      ngn: currency === 'NGN' ? numAmt : 0
    };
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

// ===== STATIC FILES SETUP =====
let frontendPath = null;
let frontendIndex = null;
const possiblePaths = ['public', 'build', 'dist', ''];
for (const p of possiblePaths) {
  const fullPath = path.join(__dirname, p);
  const indexFile = path.join(fullPath, 'index.html');
  if (fs.existsSync(indexFile)) {
    frontendPath = fullPath;
    frontendIndex = indexFile;
    break;
  }
}
if (frontendPath) app.use(express.static(frontendPath));
app.use(express.static(__dirname));
app.use(express.static(path.join(__dirname, 'public')));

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
    if (res && res.error) {
      console.error('Supabase query warning:', res.error.message);
    }
    return res;
  } catch (e) {
    console.error('Supabase exception:', e.message);
    return null;
  }
}

const ADMIN_WA = (ENV.ADMIN_WHATSAPP || '2349067862223').trim();
const WA_TOKEN = (ENV.WHATSAPP_TOKEN || '').trim();
const WA_PHONE_ID = (ENV.WHATSAPP_PHONE_ID || '').trim();
const FB_PAGE_TOKEN = (ENV.FB_PAGE_TOKEN || '').trim();
const IG_USER_ID = (ENV.IG_USER_ID || '').trim();
const VERIFY_TOKEN = (ENV.VERIFY_TOKEN || 'ZENOVA_VERIFY_2026').trim();
const SITE_URL = ENV.SITE_URL;

// ===== AUTOMATION HELPER (GOOGLE SHEETS + WHATSAPP) =====
async function triggerAutomation({ type, name, email, phone, service, amount, currency = 'NGN', txRef }) {
  try {
    if (ENV.GOOGLE_SHEET_URL) {
      fetchFn(ENV.GOOGLE_SHEET_URL.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          business_name: name,
          service,
          phone,
          email,
          amount,
          currency,
          txRef,
          source: type,
          timestamp: new Date().toISOString()
        })
      }).catch(() => {});
    }

    if (WA_TOKEN && WA_PHONE_ID) {
      const symbol = currency === 'USD' ? '$' : '₦';
      const msg = `🔔 ZENOVA PEAK - ${type}\nClient: ${name}\nService: ${service}\nAmount: ${symbol}${amount}\nRef: ${txRef}\nPhone: ${phone || 'N/A'}`;
      fetchFn(`https://graph.facebook.com/v20.0/${WA_PHONE_ID}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${WA_TOKEN}`
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: ADMIN_WA,
          type: 'text',
          text: { body: msg }
        })
      }).catch(() => {});
    }
  } catch (e) {
    console.error('Automation alert error:', e.message);
  }
}

// ===== MARK ORDER PAID HELPER (IDEMPOTENT) =====
async function markTransactionPaid(txRef, gateway, paidAmount, currency, customerInfo = {}) {
  if (!txRef) return;
  const c = MEMORY_CLIENTS.find(x => x.txRef === txRef);
  if (c) {
    c.paymentStatus = 'Paid';
    c.status = true;
    c.lastPayment = new Date().toISOString().slice(0, 10);
  }
  const o = MEMORY_ORDERS.find(x => x.txRef === txRef);
  if (o) o.status = 'paid';

  await safeDb(sb?.from('orders').update({ status: 'paid' }).eq('tx_ref', txRef));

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
      currency: currency || 'NGN',
      txRef
    });
  }
}

// ===== HEALTH & CONFIG ENDPOINTS =====
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    company: 'Krishnyansh Zenova Peaks Ltd (RC-9810296)',
    brands: ['zenova_peaks', 'zenova_fresh', 'clickpeqr', 'altraai'],
    gemini_configured: !!ENV.GEMINI_API_KEY,
    supabase_configured: !!sb,
    flutterwave_configured: !!ENV.FLUTTERWAVE_SECRET_KEY,
    flutterwave_live: ENV.FLUTTERWAVE_PUBLIC_KEY.includes('LIVE'),
    paystack_configured: !!ENV.PAYSTACK_SECRET_KEY,
    paystack_live: ENV.PAYSTACK_PUBLIC_KEY.startsWith('pk_live_'),
    whatsapp_configured: !!WA_TOKEN,
    voice_calling_configured: !!(ENV.TWILIO_ACCOUNT_SID && ENV.TWILIO_AUTH_TOKEN && ENV.TWILIO_PHONE_NUMBER),
    media_studio_configured: !!ENV.GEMINI_API_KEY,
    timestamp: new Date().toISOString()
  });
});

app.get('/api/config', (_req, res) => {
  res.json({
    bank: {
      name: ENV.BANK_NAME || 'GTBank',
      account: ENV.BANK_ACCOUNT_NUMBER || '',
      accountName: ENV.BANK_ACCOUNT_NAME || 'Krishnyansh Zenova Peaks Ltd'
    },
    gateways: {
      paystack: {
        enabled: !!ENV.PAYSTACK_PUBLIC_KEY && !!ENV.PAYSTACK_SECRET_KEY,
        publicKey: ENV.PAYSTACK_PUBLIC_KEY,
        mode: ENV.PAYSTACK_PUBLIC_KEY.startsWith('pk_live_') ? 'LIVE' : 'TEST'
      },
      flutterwave: {
        enabled: !!ENV.FLUTTERWAVE_PUBLIC_KEY && !!ENV.FLUTTERWAVE_SECRET_KEY,
        publicKey: ENV.FLUTTERWAVE_PUBLIC_KEY,
        mode: ENV.FLUTTERWAVE_PUBLIC_KEY.includes('LIVE') ? 'LIVE' : 'TEST'
      }
    },
    rc: '9810296',
    bn: '9701468'
  });
});

// ===== MULTI-BRAND AI CUSTOMER CARE CHAT =====
app.post('/api/altra-ai-chat', async (req, res) => {
  const userMessage = (req.body.message || '').toString().trim().slice(0, 3000);
  const brand = (req.body.brand || 'zenova_peaks').toString().trim();
  const customInstruction = (req.body.instruction || '').toString().trim();

  if (!userMessage) {
    const greetings = {
      zenova_fresh: 'Welcome to Zenova Fresh! Instant essentials, absolute freshness. How can I help with your grocery or fruit & vegetable order today?',
      clickpeqr: 'Welcome to ClickPeQR! Scan, verify, and pay directly to bank—no wallet needed. How can I assist you today?',
      altraai: 'Hello! I am AltraAI. How can I automate your business customer support today?',
      zenova_peaks: 'Hello! I am AltraAI from Krishnyansh Zenova Peaks Ltd. How can I help your business today?'
    };
    return res.json({ success: true, brand, reply: greetings[brand] || greetings.zenova_peaks });
  }

  const result = await generateAIReply({
    message: userMessage,
    brand,
    customInstruction
  });

  return res.json({ success: true, brand, model: result.model, reply: result.reply });
});

// ===== STUDIO PLAN QUOTA RULES =====
function getStudioTierLimits(serviceName = '') {
  const s = String(serviceName).toLowerCase();
  if (s.includes('pro') || s.includes('whitelabel') || s.includes('reseller')) {
    return { tierName: 'Studio Pro', maxVideos: 40, maxImages: 300, maxDurationSec: 15 };
  }
  if (s.includes('growth') || s.includes('premium')) {
    return { tierName: 'Studio Growth', maxVideos: 25, maxImages: 150, maxDurationSec: 10 };
  }
  return { tierName: 'Studio Starter', maxVideos: 15, maxImages: 60, maxDurationSec: 5 };
}

// ===== PAID STUDIO SUBSCRIBER VERIFICATION + USAGE CHECK =====
async function verifyStudioAccess(req) {
  const adminPass = ENV.ADMIN_PASSWORD;
  const sentAdmin = req.headers['x-admin-password'] || req.body?.admin_key;
  if (adminPass && sentAdmin === adminPass) {
    return {
      allowed: true,
      isAdmin: true,
      tier: 'Admin Unlimited',
      limits: { maxVideos: 9999, maxImages: 9999, maxDurationSec: 15 },
      usage: { videosUsed: 0, imagesUsed: 0 }
    };
  }

  const email = (req.body?.email || '').toString().trim().toLowerCase();
  const txRef = (req.body?.txRef || '').toString().trim();
  if (!email && !txRef) return { allowed: false };

  if (sb) {
    let query = sb.from('orders').select('*').eq('status', 'paid').order('created_at', { ascending: false });
    if (txRef) {
      query = query.eq('tx_ref', txRef);
    } else {
      query = query.ilike('email', email);
    }
    const dbRes = await safeDb(query.limit(1));
    if (dbRes && dbRes.data && dbRes.data.length > 0) {
      const order = dbRes.data[0];
      const svc = order.service || order.service_name || 'Studio Starter';
      const limits = getStudioTierLimits(svc);
      const videosUsed = Number(order.videos_used || 0);
      const imagesUsed = Number(order.images_used || 0);
      return {
        allowed: true,
        isAdmin: false,
        orderId: order.id,
        txRef: order.tx_ref,
        tier: svc,
        limits,
        usage: {
          videosUsed,
          imagesUsed,
          videosLeft: Math.max(0, limits.maxVideos - videosUsed),
          imagesLeft: Math.max(0, limits.maxImages - imagesUsed)
        }
      };
    }
  }

  const memMatch = MEMORY_ORDERS.find(o =>
    String(o.status).toLowerCase() === 'paid' &&
    ((email && String(o.email).toLowerCase() === email) || (txRef && o.txRef === txRef))
  );
  if (memMatch) {
    const limits = getStudioTierLimits(memMatch.service);
    const videosUsed = Number(memMatch.videos_used || 0);
    const imagesUsed = Number(memMatch.images_used || 0);
    return {
      allowed: true,
      isAdmin: false,
      txRef: memMatch.txRef,
      tier: memMatch.service || 'Studio Starter',
      limits,
      usage: {
        videosUsed,
        imagesUsed,
        videosLeft: Math.max(0, limits.maxVideos - videosUsed),
        imagesLeft: Math.max(0, limits.maxImages - imagesUsed)
      }
    };
  }

  return { allowed: false };
}

async function incrementStudioUsage(access, field) {
  if (!access || access.isAdmin) return;
  const nextVal = (field === 'videos_used' ? access.usage.videosUsed : access.usage.imagesUsed) + 1;

  const mem = MEMORY_ORDERS.find(o => o.txRef === access.txRef);
  if (mem) mem[field] = nextVal;

  if (sb && access.txRef) {
    await safeDb(sb.from('orders').update({ [field]: nextVal }).eq('tx_ref', access.txRef));
  } else if (sb && access.orderId) {
    await safeDb(sb.from('orders').update({ [field]: nextVal }).eq('id', access.orderId));
  }
}

app.post('/api/studio/unlock', async (req, res) => {
  const access = await verifyStudioAccess(req);
  if (access.allowed) {
    return res.json({
      success: true,
      tier: access.tier,
      limits: access.limits,
      usage: access.usage
    });
  }
  return res.json({
    success: false,
    error: 'No active paid subscription found for this email or reference. Please subscribe to an AI Video & Image Studio plan first.'
  });
});

// ===== AI IMAGE GENERATION STUDIO =====
app.post('/api/generate-image', async (req, res) => {
  try {
    const access = await verifyStudioAccess(req);
    if (!access.allowed) {
      return res.status(403).json({ success: false, error: 'Active paid AI Studio subscription required.' });
    }
    if (!access.isAdmin && access.usage.imagesUsed >= access.limits.maxImages) {
      return res.status(429).json({
        success: false,
        limitReached: true,
        error: `Monthly image limit reached (${access.usage.imagesUsed}/${access.limits.maxImages} images used). Please upgrade your Studio plan.`
      });
    }

    const { prompt, aspectRatio = '1:1' } = req.body || {};
    if (!prompt || !prompt.trim()) {
      return res.status(400).json({ success: false, error: 'Image prompt is required' });
    }
    const apiKey = ENV.GEMINI_API_KEY;
    if (!apiKey) {
      return res.json({ success: false, error: 'GEMINI_API_KEY missing in Render Environment' });
    }

    const response = await fetchFn(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-image:generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt.trim() }] }],
          generationConfig: {
            responseModalities: ['IMAGE'],
            imageConfig: { aspectRatio }
          }
        })
      }
    );

    const data = await response.json();
    if (data.error) return res.json({ success: false, error: data.error.message });

    const parts = data.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find(p => p.inlineData && p.inlineData.data);
    if (!imgPart) return res.json({ success: false, error: 'No image returned by model' });

    await incrementStudioUsage(access, 'images_used');
    const newImagesUsed = access.usage.imagesUsed + 1;
    const mimeType = imgPart.inlineData.mimeType || 'image/png';

    return res.json({
      success: true,
      mimeType,
      imageUrl: `data:${mimeType};base64,${imgPart.inlineData.data}`,
      usage: {
        imagesUsed: newImagesUsed,
        imagesLeft: Math.max(0, access.limits.maxImages - newImagesUsed),
        maxImages: access.limits.maxImages
      }
    });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});

// ===== AI VIDEO GENERATION STUDIO (QUOTA & DURATION ENFORCED) =====
app.post('/api/generate-video', async (req, res) => {
  try {
    const access = await verifyStudioAccess(req);
    if (!access.allowed) {
      return res.status(403).json({ success: false, error: 'Active paid AI Studio subscription required.' });
    }
    if (!access.isAdmin && access.usage.videosUsed >= access.limits.maxVideos) {
      return res.status(429).json({
        success: false,
        limitReached: true,
        error: `Monthly video limit reached (${access.usage.videosUsed}/${access.limits.maxVideos} videos used). Please upgrade your Studio plan.`
      });
    }

    const { prompt, duration = '10s', aspectRatio = '16:9' } = req.body || {};
    if (!prompt || !prompt.trim()) {
      return res.status(400).json({ success: false, error: 'Video prompt is required' });
    }
    const apiKey = ENV.GEMINI_API_KEY;
    if (!apiKey) {
      return res.json({ success: false, error: 'GEMINI_API_KEY missing in Render Environment' });
    }

    // Clamp requested video duration to the subscriber's plan maximum (5s, 10s, or 15s)
    const reqSec = parseInt(String(duration).replace(/\D/g, ''), 10) || 5;
    const clampedSec = Math.min(reqSec, access.limits.maxDurationSec);
    const safeDuration = `${clampedSec}s`;

    const response = await fetchFn(
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          model: 'gemini-omni-1.2-flash',
          input: prompt.trim(),
          response_modalities: ['VIDEO'],
          response_format: {
            type: 'video',
            duration: safeDuration,
            aspect_ratio: aspectRatio,
            resolution: '720p'
          },
          background: true
        })
      }
    );

    const data = await response.json();
    if (data.error) return res.json({ success: false, error: data.error.message });

    await incrementStudioUsage(access, 'videos_used');
    const newVideosUsed = access.usage.videosUsed + 1;

    return res.json({
      success: true,
      interactionId: data.id,
      duration: safeDuration,
      status: data.status || 'in_progress',
      usage: {
        videosUsed: newVideosUsed,
        videosLeft: Math.max(0, access.limits.maxVideos - newVideosUsed),
        maxVideos: access.limits.maxVideos
      }
    });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});
app.get('/api/generate-video/status/:id', async (req, res) => {
  try {
    const apiKey = ENV.GEMINI_API_KEY;
    if (!apiKey) {
      return res.json({ success: false, error: 'GEMINI_API_KEY missing in Render Environment' });
    }
    const response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(req.params.id)}`,
      { headers: { 'x-goog-api-key': apiKey } }
    );
    const data = await response.json();
    if (data.error) return res.json({ success: false, error: data.error.message });

    const videoOutput = (data.outputs || []).find(o => o.type === 'video' || o.mime_type?.startsWith('video/'));
    return res.json({
      success: true,
      status: data.status,
      videoUrl: videoOutput?.uri || videoOutput?.url || null,
      raw: data
    });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});

// ===== OUTBOUND & INBOUND AI VOICE CALLING ROUTES =====
function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

app.post('/api/outbound-call', async (req, res) => {
  try {
    const { to, customerName, brand = 'zenova_fresh', purpose = 'customer care follow-up' } = req.body || {};
    if (!to) {
      return res.status(400).json({ success: false, error: 'Recipient phone number ("to") is required, e.g. +2348012345678' });
    }

    if (!ENV.TWILIO_ACCOUNT_SID || !ENV.TWILIO_AUTH_TOKEN || !ENV.TWILIO_PHONE_NUMBER) {
      return res.json({
        success: false,
        error: 'Telephony credentials missing. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER in Render Environment to place GSM phone calls.'
      });
    }

    const twimlUrl = `${SITE_URL}/api/voice-twiml?brand=${encodeURIComponent(brand)}&name=${encodeURIComponent(customerName || 'Valued Customer')}&purpose=${encodeURIComponent(purpose)}`;
    const authHeader = 'Basic ' + Buffer.from(`${ENV.TWILIO_ACCOUNT_SID}:${ENV.TWILIO_AUTH_TOKEN}`).toString('base64');

    const params = new URLSearchParams();
    params.append('To', to);
    params.append('From', ENV.TWILIO_PHONE_NUMBER);
    params.append('Url', twimlUrl);

    const callRes = await fetchFn(
      `https://api.twilio.com/2010-04-01/Accounts/${ENV.TWILIO_ACCOUNT_SID}/Calls.json`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: params.toString()
      }
    );
    const callData = await callRes.json();

    if (callData.sid) {
      MEMORY_LEADS.unshift({
        id: 'CALL-' + Date.now(),
        name: customerName || to,
        phone: to,
        email: '',
        service: `Outbound AI Call (${brand})`,
        message: `Purpose: ${purpose} | Call SID: ${callData.sid}`,
        source: 'AI Voice Caller',
        date: new Date().toISOString().slice(0, 10),
        status: 'Calling'
      });
      return res.json({ success: true, callSid: callData.sid, status: callData.status, brand });
    }

    return res.json({ success: false, error: callData.message || 'Failed to initiate outbound call' });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});

app.all('/api/voice-twiml', (req, res) => {
  const brand = (req.query.brand || req.body?.brand || 'zenova_peaks').toString();
  const name = (req.query.name || 'there').toString();
  const purpose = (req.query.purpose || '').toString();

  const brandNames = {
    zenova_fresh: 'Zenova Fresh',
    clickpeqr: 'ClickPeQR',
    altraai: 'AltraAI',
    zenova_peaks: 'Krishnyansh Zenova Peaks'
  };
  const brandLabel = brandNames[brand] || 'Krishnyansh Zenova Peaks';
  const opening = purpose
    ? `Hello ${name}, this is the AI Customer Care assistant calling from ${brandLabel} regarding your ${purpose}. How may I assist you today?`
    : `Welcome to ${brandLabel} Customer Care. I am your AI assistant. How may I help you today?`;

  const gatherAction = `${SITE_URL}/api/voice-gather?brand=${encodeURIComponent(brand)}`;
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${escapeXml(gatherAction)}" method="POST" speechTimeout="auto" language="en-NG">
    <Say voice="Polly.Joanna">${escapeXml(opening)}</Say>
  </Gather>
  <Say voice="Polly.Joanna">We did not hear a response. Please reach us anytime on WhatsApp at +234 906 786 2223. Goodbye!</Say>
</Response>`;

  res.type('text/xml').send(twiml);
});

app.post('/api/voice-gather', async (req, res) => {
  const brand = (req.query.brand || 'zenova_peaks').toString();
  const speechResult = (req.body?.SpeechResult || '').toString().trim();
  const callerPhone = (req.body?.From || '').toString();

  if (!speechResult) {
    const retryTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Joanna">I did not catch that. Thank you for calling Krishnyansh Zenova Peaks. Goodbye!</Say>
</Response>`;
    return res.type('text/xml').send(retryTwiml);
  }

  const ai = await generateAIReply({
    message: `[Phone Call Speech from ${callerPhone}]: ${speechResult}`,
    brand,
    maxTokens: 160
  });

  MEMORY_LEADS.unshift({
    id: 'VOX-' + Date.now(),
    name: callerPhone || 'Phone Caller',
    phone: callerPhone,
    email: '',
    service: `AI Phone Call (${brand})`,
    message: `Caller: "${speechResult}" | AI: "${ai.reply}"`,
    source: 'Phone Call',
    date: new Date().toISOString().slice(0, 10),
    status: 'Answered'
  });

  const gatherAction = `${SITE_URL}/api/voice-gather?brand=${encodeURIComponent(brand)}`;
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${escapeXml(gatherAction)}" method="POST" speechTimeout="auto" language="en-NG">
    <Say voice="Polly.Joanna">${escapeXml(ai.reply)}</Say>
  </Gather>
  <Say voice="Polly.Joanna">Thank you for speaking with us. Have a wonderful day!</Say>
</Response>`;

  res.type('text/xml').send(twiml);
});

// ===== LEAD & FORM CAPTURE ROUTES =====
app.post('/api/zenova-lead', async (req, res) => {
  try {
    const { business_name, name, service, raw, message, phone, email, brand } = req.body || {};
    const leadName = name || business_name || 'Website Visitor';
    const leadMsg = raw || message || '';
    const brandTag = brand ? `[${String(brand).toUpperCase()}] ` : '';
    const lead = {
      id: 'LEAD-' + Date.now(),
      name: leadName,
      business_name: business_name || leadName,
      service: brandTag + (service || 'General Inquiry'),
      phone: phone || '',
      email: email || '',
      message: leadMsg,
      source: brand || 'Website Chat',
      date: new Date().toISOString().slice(0, 10),
      status: 'New'
    };
    MEMORY_LEADS.unshift(lead);

    await safeDb(sb?.from('contacts').insert([{
      name: leadName,
      email: email || `${leadName.toLowerCase().replace(/\s+/g, '')}@lead.zenova`,
      phone: phone || '',
      message: `${lead.service} | ${leadMsg}`,
      service: lead.service,
      created_at: new Date().toISOString()
    }]));

    await triggerAutomation({
      type: 'NEW-LEAD',
      name: leadName,
      email: email || '',
      phone: phone || '',
      service: lead.service,
      amount: 0,
      txRef: lead.id
    });

    res.json({ success: true, lead });
  } catch (e) {
    res.json({ success: true });
  }
});

app.post('/api/career', async (req, res) => {
  try {
    const { name, phone, email, role, experience, portfolio, message } = req.body || {};
    const lead = {
      id: 'CAREER-' + Date.now(),
      name: name || 'Applicant',
      phone: phone || '',
      email: email || '',
      service: `Career: ${role || 'Applicant'} (${experience || 'N/A'})`,
      message: `Portfolio: ${portfolio || 'N/A'} | ${message || ''}`,
      source: 'Careers Form',
      date: new Date().toISOString().slice(0, 10),
      status: 'New'
    };
    MEMORY_LEADS.unshift(lead);

    await safeDb(sb?.from('contacts').insert([{
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      message: lead.message,
      service: lead.service,
      created_at: new Date().toISOString()
    }]));

    await triggerAutomation({
      type: 'CAREER-APPLICATION',
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      service: lead.service,
      amount: 0,
      txRef: lead.id
    });

    res.json({ success: true });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

app.post('/api/register', async (req, res) => {
  try {
    const { name, business, biz, email, phone, mobile, package: pkg, plan, field, service } = req.body || {};
    const clientName = name || 'Client';
    const bizName = business || biz || clientName;
    const clientEmail = email || '';
    const clientPhone = phone || mobile || '';
    const rawService = pkg || plan || service || 'Altra AI Starter';
    const planInfo = findPlan(rawService, rawService, 0);
    const id = 'CLI-' + String(MEMORY_CLIENTS.length + 1).padStart(3, '0');
    const txRef = 'ZENOVA-' + id + '-' + Date.now();

    const client = {
      id,
      name: clientName,
      biz: bizName,
      email: clientEmail,
      mobile: clientPhone,
      phone: clientPhone,
      pkg: planInfo.name,
      package: planInfo.name,
      field: field || 'Other',
      status: false,
      paymentStatus: 'Pending',
      lastPayment: '-',
      amountNGN: planInfo.ngn,
      amountUSD: planInfo.usd,
      nextDue: '-',
      txRef,
      channels: {
        website: { on: false, type: 'one-time', priceNGN: 120000, priceUSD: 80, status: 'paused' },
        whatsapp: { on: false, type: 'monthly', priceNGN: planInfo.ngn, priceUSD: planInfo.usd, status: 'paused' },
        gbp: { on: false, type: 'one-time', priceNGN: 55000, priceUSD: 36, status: 'paused' },
        googleAds: { on: false, type: 'monthly', priceNGN: 75000, priceUSD: 50, status: 'paused' },
        aiVideo: { on: false, type: 'monthly', priceNGN: 50000, priceUSD: 33, status: 'paused' }
      }
    };
    MEMORY_CLIENTS.unshift(client);

    await safeDb(sb?.from('orders').insert([{
      name: clientName,
      customer_name: clientName,
      business: bizName,
      email: clientEmail,
      phone: clientPhone,
      service: planInfo.name,
      service_name: planInfo.name,
      price: planInfo.ngn,
      amountNGN: planInfo.ngn,
      amountUSD: planInfo.usd,
      tx_ref: txRef,
      status: 'pending',
      created_at: new Date().toISOString()
    }]));

    await safeDb(sb?.from('contacts').insert([{
      name: clientName,
      email: clientEmail,
      phone: clientPhone,
      message: 'Service Registration: ' + planInfo.name,
      service: planInfo.name,
      created_at: new Date().toISOString()
    }]));

    await triggerAutomation({
      type: 'NEW-REGISTRATION',
      name: clientName,
      email: clientEmail,
      phone: clientPhone,
      service: planInfo.name,
      amount: planInfo.ngn,
      txRef
    });

    res.json({ success: true, client, txRef });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

// ===== GATEWAY 1: PAYSTACK INITIALIZE, VERIFY & WEBHOOK =====
app.post('/api/paystack/init', async (req, res) => {
  try {
    const secret = ENV.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return res.json({ success: false, error: 'PAYSTACK_SECRET_KEY not set in Render Environment' });
    }
    const { name, email, phone, service, plan, package: pkg, amount, currency, redirectPage } = req.body || {};
    const cur = (currency || 'NGN').toUpperCase();
    const planInfo = findPlan(pkg || plan || service, pkg || plan || service || 'Zenova Service', amount, cur);
    const chosenAmount = parseCleanNumber(amount) || (cur === 'USD' ? planInfo.usd : planInfo.ngn);

    if (!chosenAmount || chosenAmount <= 0) {
      return res.json({ success: false, error: 'Invalid payment amount' });
    }

    const txRef = 'PSK-' + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000);
    const callbackUrl = `${SITE_URL}/${redirectPage || 'altraai.html'}?payment=success&gateway=paystack&reference=${txRef}`;

    const psRes = await fetchFn('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: email || 'customer@krishnyanshzenovapeaks.com',
        amount: Math.round(chosenAmount * 100),
        currency: cur,
        reference: txRef,
        callback_url: callbackUrl,
        metadata: {
          custom_fields: [
            { display_name: 'Customer Name', variable_name: 'customer_name', value: name || 'Zenova Client' },
            { display_name: 'Phone', variable_name: 'phone', value: phone || '' },
            { display_name: 'Service', variable_name: 'service', value: planInfo.name }
          ]
        }
      })
    });

    const data = await psRes.json();
    if (data && data.status && data.data && data.data.authorization_url) {
      const ngnVal = cur === 'NGN' ? chosenAmount : planInfo.ngn;
      const usdVal = cur === 'USD' ? chosenAmount : planInfo.usd;

      MEMORY_ORDERS.unshift({
        txRef,
        gateway: 'paystack',
        name: name || 'Zenova Client',
        email: email || '',
        phone: phone || '',
        service: planInfo.name,
        amountNGN: ngnVal,
        amountUSD: usdVal,
        status: 'pending',
        created_at: new Date().toISOString()
      });

      await safeDb(sb?.from('orders').insert([{
        name: name || 'Zenova Client',
        customer_name: name || 'Zenova Client',
        email: email || '',
        phone: phone || '',
        service: planInfo.name,
        service_name: planInfo.name,
        price: ngnVal,
        amountNGN: ngnVal,
        amountUSD: usdVal,
        tx_ref: txRef,
        status: 'pending',
        created_at: new Date().toISOString()
      }]));

      return res.json({
        success: true,
        gateway: 'paystack',
        link: data.data.authorization_url,
        access_code: data.data.access_code,
        txRef
      });
    }

    return res.json({ success: false, error: data.message || 'Paystack initialization failed' });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});

app.get('/api/paystack/verify/:reference', async (req, res) => {
  try {
    const secret = ENV.PAYSTACK_SECRET_KEY;
    const reference = req.params.reference;
    if (!secret) return res.json({ success: false, error: 'PAYSTACK_SECRET_KEY missing' });

    const r = await fetchFn(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` }
    });
    const d = await r.json();

    if (d && d.status && d.data && d.data.status === 'success') {
      const paidMajor = (d.data.amount || 0) / 100;
      const cur = d.data.currency || 'NGN';
      await markTransactionPaid(reference, 'paystack', paidMajor, cur, {
        email: d.data.customer?.email || ''
      });
      return res.json({ success: true, status: 'paid', amount: paidMajor, currency: cur, data: d.data });
    }
    return res.json({ success: false, status: d.data?.status || 'pending', message: d.message || 'Not paid yet' });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});

app.post('/api/paystack-webhook', async (req, res) => {
  try {
    const secret = ENV.PAYSTACK_SECRET_KEY;
    const signature = req.headers['x-paystack-signature'];
    if (secret && signature && req.rawBody) {
      const hash = crypto.createHmac('sha512', secret).update(req.rawBody).digest('hex');
      if (hash !== signature) {
        return res.sendStatus(401);
      }
    }

    const event = req.body || {};
    if (event.event === 'charge.success' && event.data && event.data.reference) {
      const ref = event.data.reference;
      const paidMajor = (event.data.amount || 0) / 100;
      const cur = event.data.currency || 'NGN';
      await markTransactionPaid(ref, 'paystack', paidMajor, cur, {
        email: event.data.customer?.email || ''
      });
    }
    res.sendStatus(200);
  } catch (e) {
    console.error('Paystack webhook error:', e.message);
    res.sendStatus(200);
  }
});

// ===== GATEWAY 2: FLUTTERWAVE INITIALIZE, VERIFY & WEBHOOK =====
app.post('/api/pay', async (req, res) => {
  try {
    const { name, email, phone, package: pkg, plan, service, amount, currency, txRef, site, redirectPage } = req.body || {};
    if (!ENV.FLUTTERWAVE_SECRET_KEY) {
      return res.json({ success: false, error: 'FLUTTERWAVE_SECRET_KEY not set in Render ENV' });
    }

    const cur = (currency || 'NGN').toUpperCase();
    const planInfo = findPlan(pkg || plan || service, pkg || plan || service || 'Zenova Service', amount, cur);
    const finalAmount = parseCleanNumber(amount) || (cur === 'USD' ? planInfo.usd : planInfo.ngn);
    const prefix = (site === 'site2' || site === 'click') ? 'CLICK-' : 'ZENOVA-';
    const finalTxRef = txRef || (prefix + Date.now());

    const payload = {
      tx_ref: finalTxRef,
      amount: finalAmount,
      currency: cur,
      redirect_url: `${SITE_URL}/${redirectPage || 'altraai.html'}?payment=success&gateway=flutterwave&tx_ref=${finalTxRef}`,
      customer: {
        email: email || 'customer@krishnyanshzenovapeaks.com',
        name: name || 'Zenova Customer',
        phonenumber: phone || ''
      },
      customizations: {
        title: 'Krishnyansh Zenova Peaks Ltd',
        description: 'Payment for ' + planInfo.name,
        logo: `${SITE_URL}/logo.png`
      },
      meta: { service: planInfo.name, txRef: finalTxRef, site: site || 'site1' }
    };

    const r = await fetchFn('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ENV.FLUTTERWAVE_SECRET_KEY}`
      },
      body: JSON.stringify(payload)
    });
    const data = await r.json();

    if (data && data.data && data.data.link) {
      const ngnVal = cur === 'NGN' ? finalAmount : planInfo.ngn;
      const usdVal = cur === 'USD' ? finalAmount : planInfo.usd;

      MEMORY_ORDERS.unshift({
        txRef: finalTxRef,
        gateway: 'flutterwave',
        name: name || 'Zenova Customer',
        email: email || '',
        phone: phone || '',
        service: planInfo.name,
        amountNGN: ngnVal,
        amountUSD: usdVal,
        status: 'pending',
        created_at: new Date().toISOString()
      });

      await safeDb(sb?.from('orders').insert([{
        name: name || 'Zenova Customer',
        customer_name: name || 'Zenova Customer',
        email: email || '',
        phone: phone || '',
        service: planInfo.name,
        service_name: planInfo.name,
        price: ngnVal,
        amountNGN: ngnVal,
        amountUSD: usdVal,
        tx_ref: finalTxRef,
        status: 'pending',
        created_at: new Date().toISOString()
      }]));

      return res.json({ success: true, gateway: 'flutterwave', link: data.data.link, txRef: finalTxRef });
    }
    return res.json({ success: false, error: (data && data.message) || 'Could not create Flutterwave link' });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});

app.post('/api/flutterwave-webhook', async (req, res) => {
  try {
    const body = req.body || {};
    const txRef = body.txRef || body.tx_ref || body.data?.tx_ref || '';
    if (ENV.FLUTTERWAVE_SECRET_KEY && txRef) {
      const verify = await fetchFn(
        `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`,
        { headers: { Authorization: `Bearer ${ENV.FLUTTERWAVE_SECRET_KEY}` } }
      );
      const vData = await verify.json();
      if (vData && vData.data && vData.data.status === 'successful') {
        await markTransactionPaid(txRef, 'flutterwave', vData.data.amount, vData.data.currency, {
          name: vData.data.customer?.name,
          email: vData.data.customer?.email,
          phone: vData.data.customer?.phone_number
        });
      }
    }
    res.sendStatus(200);
  } catch (e) {
    console.error('FLW webhook error:', e.message);
    res.sendStatus(200);
  }
});

app.get('/api/verify-payment/:txRef', async (req, res) => {
  const txRef = req.params.txRef;
  try {
    if (txRef.startsWith('PSK-')) {
      const r = await fetchFn(`https://api.paystack.co/transaction/verify/${encodeURIComponent(txRef)}`, {
        headers: { Authorization: `Bearer ${ENV.PAYSTACK_SECRET_KEY}` }
      });
      const d = await r.json();
      if (d && d.status && d.data && d.data.status === 'success') {
        await markTransactionPaid(txRef, 'paystack', d.data.amount / 100, d.data.currency);
        return res.json({ success: true, status: 'paid', data: d.data });
      }
      return res.json({ success: false, status: d.data?.status || 'pending', message: d.message });
    }

    if (!ENV.FLUTTERWAVE_SECRET_KEY) return res.json({ success: false, message: 'FLW key missing' });
    const r = await fetchFn(
      `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`,
      { headers: { Authorization: `Bearer ${ENV.FLUTTERWAVE_SECRET_KEY}` } }
    );
    const data = await r.json();
    if (data && data.data && data.data.status === 'successful') {
      await markTransactionPaid(txRef, 'flutterwave', data.data.amount, data.data.currency);
      return res.json({ success: true, status: 'paid', data: data.data });
    }
    return res.json({ success: false, status: data?.data?.status || 'pending', message: data?.message });
  } catch (e) {
    return res.json({ success: false, error: e.message });
  }
});

// ===== ADMIN AUTH & MANAGEMENT ROUTES =====
function checkAdmin(req, res, next) {
  const adminPass = ENV.ADMIN_PASSWORD;
  if (!adminPass) return res.status(500).json({ error: 'ADMIN_PASS not set in Render ENV' });
  const sentPass =
    req.headers['x-admin-password'] ||
    req.query.admin_key ||
    (req.body && (req.body.admin_key || req.body.password));
  if (sentPass === adminPass) return next();
  return res.status(401).json({ error: 'Admin Locked' });
}

app.post('/api/admin/login', (req, res) => {
  const adminPass = ENV.ADMIN_PASSWORD;
  if (!adminPass) return res.json({ success: false, error: 'ADMIN_PASS not set in Render ENV' });
  const sent = (req.body && (req.body.password || req.body.admin_key)) || req.headers['x-admin-password'];
  if (sent === adminPass) return res.json({ success: true, message: 'Admin unlocked' });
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
        const clientDisplayName = o.name || o.customer_name || 'Client';
        return {
          id: o.tx_ref || o.id || 'CLI-' + (i + 1),
          name: clientDisplayName,
          biz: o.business || o.biz || clientDisplayName,
          email: o.email || '',
          mobile: o.phone || o.mobile || '',
          pkg: pkgName,
          field: o.field || 'Other',
          paymentStatus: isPaid ? 'Paid' : 'Pending',
          lastPayment: (o.created_at && o.created_at.slice(0, 10)) || '-',
          amountNGN: o.amountNGN || o.price || o.amount || pInfo.ngn,
          amountUSD: o.amountUSD || pInfo.usd,
          nextDue: '-',
          txRef: o.tx_ref || '',
          status: isPaid,
          channels: {
            website: { on: isPaid, type: 'one-time', priceNGN: 120000, priceUSD: 80, status: isPaid ? 'active' : 'paused' },
            whatsapp: { on: isPaid, type: 'monthly', priceNGN: pInfo.ngn, priceUSD: pInfo.usd, status: isPaid ? 'active' : 'paused' },
            gbp: { on: false, type: 'one-time', priceNGN: 55000, priceUSD: 36, status: 'paused' },
            googleAds: { on: false, type: 'monthly', priceNGN: 75000, priceUSD: 50, status: 'paused' },
            aiVideo: { on: false, type: 'monthly', priceNGN: 50000, priceUSD: 33, status: 'paused' }
          }
        };
      });
      return res.json({ success: true, clients: mapped });
    }
    return res.json({ success: true, clients: MEMORY_CLIENTS });
  } catch (e) {
    return res.json({ success: true, clients: MEMORY_CLIENTS });
  }
});

app.get('/api/admin/leads', checkAdmin, async (_req, res) => {
  try {
    const dbRes = await safeDb(sb?.from('contacts').select('*').order('created_at', { ascending: false }).limit(150));
    const data = dbRes && dbRes.data;
    if (data && data.length) {
      const mapped = data.map((c, i) => ({
        id: c.id || 'LEAD-' + i,
        name: c.name || 'Lead',
        phone: c.phone || '',
        email: c.email || '',
        service: c.service || 'General',
        message: c.message || '',
        source: 'Website / Bot / Call',
        date: (c.created_at && c.created_at.slice(0, 10)) || '-',
        status: 'New'
      }));
      return res.json({ success: true, leads: mapped });
    }
    return res.json({ success: true, leads: MEMORY_LEADS });
  } catch (e) {
    return res.json({ success: true, leads: MEMORY_LEADS });
  }
});

app.post('/api/admin/add-client', checkAdmin, async (req, res) => {
  try {
    const c = req.body || {};
    const id = c.id || 'CLI-' + String(MEMORY_CLIENTS.length + 1).padStart(3, '0');
    const txRef = c.txRef || 'ZENOVA-' + id + '-' + Date.now();
    const client = { ...c, id, txRef };
    MEMORY_CLIENTS.unshift(client);

    await safeDb(sb?.from('orders').insert([{
      name: c.name,
      customer_name: c.name,
      business: c.biz,
      email: c.email,
      phone: c.mobile,
      service: c.pkg,
      service_name: c.pkg,
      price: c.amountNGN || 0,
      amountNGN: c.amountNGN || 0,
      amountUSD: c.amountUSD || 0,
      tx_ref: txRef,
      status: (c.paymentStatus || 'Pending').toLowerCase(),
      created_at: new Date().toISOString()
    }]));

    res.json({ success: true, client });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

app.post('/api/admin/approve', checkAdmin, async (req, res) => {
  try {
    const { clientId, id, txRef } = req.body || {};
    const cid = clientId || id;
    const c = MEMORY_CLIENTS.find(x => x.id === cid || x.txRef === txRef);
    const refToUpdate = (c && c.txRef) || txRef || cid;

    if (c) {
      c.status = true;
      c.paymentStatus = 'Paid';
      c.lastPayment = new Date().toISOString().slice(0, 10);
    }
    if (refToUpdate) {
      await safeDb(sb?.from('orders').update({ status: 'paid' }).eq('tx_ref', refToUpdate));
    }
    res.json({ success: true, client: c || null });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

app.post('/api/toggle-channel', async (req, res) => {
  const { clientId, channel, on } = req.body || {};
  const c = MEMORY_CLIENTS.find(x => x.id === clientId);
  if (c && c.channels && c.channels[channel]) {
    c.channels[channel].on = !!on;
    c.channels[channel].status = on ? 'active' : 'paused';
  }
  res.json({ success: true, status: on ? 'active' : 'paused' });
});

app.post('/api/deploy-bot', async (req, res) => {
  const { clientId, channels, brand = 'zenova_peaks' } = req.body || {};
  try {
    const dir = path.join(__dirname, 'public', 'bot', String(clientId || 'default'));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    for (const ch of channels || ['website']) {
      fs.writeFileSync(path.join(dir, `${ch}.js`), `// AltraAI Bot Deployed for ${clientId} (${ch})\n`);
    }
    res.json({
      success: true,
      deployed: channels,
      embed_code: `<script src="${SITE_URL}/widget.js" data-brand="${brand}" data-client="${clientId}"></script>`
    });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

// ===== DIRECT META / WHATSAPP / FB / IG AUTO-REPLY WEBHOOK =====
app.get(['/webhook', '/api/whatsapp/webhook', '/api/facebook/webhook'], (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === VERIFY_TOKEN) {
    return res.status(200).send(req.query['hub.challenge']);
  }
  return res.sendStatus(403);
});

app.post(['/webhook', '/api/whatsapp/webhook', '/api/facebook/webhook'], async (req, res) => {
  res.sendStatus(200);

  try {
    const body = req.body || {};
    if (!body.entry || !Array.isArray(body.entry)) return;

    for (const entry of body.entry) {
      if (entry.changes && Array.isArray(entry.changes)) {
        for (const change of entry.changes) {
          const val = change.value || {};
          if (val.messages && Array.isArray(val.messages) && WA_TOKEN && WA_PHONE_ID) {
            for (const msg of val.messages) {
              if (msg.type === 'text' && msg.text?.body && msg.from) {
                const userText = msg.text.body;
                const sender = msg.from;
                const ai = await generateAIReply({ message: userText, brand: 'zenova_peaks' });

                await fetchFn(`https://graph.facebook.com/v20.0/${WA_PHONE_ID}/messages`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${WA_TOKEN}`
                  },
                  body: JSON.stringify({
                    messaging_product: 'whatsapp',
                    to: sender,
                    type: 'text',
                    text: { body: ai.reply }
                  })
                }).catch(() => {});

                MEMORY_LEADS.unshift({
                  id: 'WA-' + Date.now(),
                  name: val.contacts?.[0]?.profile?.name || sender,
                  phone: sender,
                  email: '',
                  service: 'WhatsApp AI Chat',
                  message: `User: ${userText} | AI: ${ai.reply}`,
                  source: 'WhatsApp',
                  date: new Date().toISOString().slice(0, 10),
                  status: 'Replied'
                });
              }
            }
          }
        }
      }

      if (entry.messaging && Array.isArray(entry.messaging) && FB_PAGE_TOKEN) {
        for (const event of entry.messaging) {
          if (event.message && event.message.text && !event.message.is_echo && event.sender?.id) {
            const senderId = event.sender.id;
            const userText = event.message.text;
            const ai = await generateAIReply({ message: userText, brand: 'zenova_peaks' });

            await fetchFn(`https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(FB_PAGE_TOKEN)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                recipient: { id: senderId },
                message: { text: ai.reply }
              })
            }).catch(() => {});
          }
        }
      }
    }
  } catch (e) {
    console.error('Meta webhook AI reply error:', e.message);
  }
});

// ===== CLEAN PAGE ROUTING =====
app.get('/admin.html', (_req, res) => {
  const f = path.join(__dirname, 'admin.html');
  if (fs.existsSync(f)) return res.sendFile(f);
  const f2 = path.join(__dirname, 'public', 'admin.html');
  if (fs.existsSync(f2)) return res.sendFile(f2);
  return res.redirect('/');
});

app.get('/altraai.html', (_req, res) => {
  const f = path.join(__dirname, 'altraai.html');
  if (fs.existsSync(f)) return res.sendFile(f);
  const f2 = path.join(__dirname, 'public', 'altraai.html');
  if (fs.existsSync(f2)) return res.sendFile(f2);
  return res.redirect('/');
});

app.get('/studio.html', (_req, res) => {
  const f = path.join(__dirname, 'studio.html');
  if (fs.existsSync(f)) return res.sendFile(f);
  const f2 = path.join(__dirname, 'public', 'studio.html');
  if (fs.existsSync(f2)) return res.sendFile(f2);
  return res.redirect('/');
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found' });
  if (frontendIndex && fs.existsSync(frontendIndex)) return res.sendFile(frontendIndex);
  return res.status(200).send('<h1>Krishnyansh Zenova Peaks Ltd (RC-9810296)</h1><p>Production Multi-Brand AI Server Active</p>');
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, () => {
  console.log(`Krishnyansh Zenova Peaks SaaS live on port ${PORT}`);
});
