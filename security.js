'use strict';
/**
 * security.js — Krishnyansh Zenova Peaks Ltd
 * Plug-in security + SEO layer for server.js.
 *
 * In server.js, right AFTER the line  app.use(express.urlencoded({ extended: true }));  add:
 *
 *   require('./security')(app, () => ({ sb, MEMORY_ORDERS }));
 *
 * Nothing else in server.js needs to change.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KNOWN_BRANDS = ['zenova_peaks', 'zenova_fresh', 'clickpeqr', 'altraai'];
const EMAIL_RE = /^[^\s@%]+@[^\s@%]+\.[^\s@%]{2,}$/;

module.exports = function applySecurity(app, getCtx) {
  const env = process.env;
  const ctx = () => getCtx() || {};
  const isAdminReq = req => { try { return !!(ctx().isAdmin && ctx().isAdmin(req)); } catch (e) { return false; } };
  const paystackSecret = () => (env.PAYSTACK_SECRET_KEY || env.PAYSTACK_SECRET || '').trim();
  const ROOT = __dirname;
  let canonicalHost = 'www.krishnyanshzenovapeaks.com';
  try { canonicalHost = new URL(env.SITE_URL || 'https://www.krishnyanshzenovapeaks.com').host; } catch (e) {}

  app.set('trust proxy', 1);

  function safeEqual(a, b) {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  }

  // ---------- 1. Headers, HTTPS and one canonical host (SEO: no duplicate sites) ----------
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    const p = req.path.toLowerCase();
    if (p.startsWith('/api/') || p === '/admin.html' || p.startsWith('/webhook')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const host = String(req.headers.host || '').toLowerCase();
      const isLocal = host.startsWith('localhost') || host.startsWith('127.');
      const proto = String(req.headers['x-forwarded-proto'] || 'https');
      if (!isLocal && host && (host !== canonicalHost || proto === 'http')) {
        if (host === canonicalHost.replace(/^www\./, '') || host === canonicalHost) {
          return res.redirect(301, `https://${canonicalHost}${req.originalUrl}`);
        }
      }
    }
    next();
  });

  // ---------- 2. Never serve server code / secrets / hidden files ----------
  app.use((req, res, next) => {
    let p = req.path;
    try { p = decodeURIComponent(p); } catch (e) {}
    if (/(^|\/)\.[^/]/.test(p) ||
        /^\/(server|security)\.js$/i.test(p) ||
        /^\/package(-lock)?\.json$/i.test(p) ||
        /^\/(node_modules|render\.yaml)/i.test(p)) {
      return res.status(404).send('Not found');
    }
    if (p.toLowerCase() === '/admin-login.html') return res.redirect(301, '/admin.html');
    next();
  });

  // ---------- 3. Rate limiting (no extra package needed) ----------
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > 3600 * 1000) hits.delete(k);
  }, 300000).unref();

  function limit(bucket, max, windowMs) {
    return (req, res, next) => {
      if (/webhook/i.test(req.path)) return next();
      const key = bucket + ':' + req.ip;
      const now = Date.now();
      const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
      if (arr.length >= max) {
        hits.set(key, arr);
        return res.status(429).json({ success: false, error: 'Too many requests. Please wait a few minutes and try again.' });
      }
      arr.push(now);
      hits.set(key, arr);
      next();
    };
  }

  app.use('/api/', limit('api', 200, 60 * 1000));
  app.use('/api/admin/login', limit('login', 6, 15 * 60 * 1000));
  app.use('/api/auth/signup', limit('signup', 6, 60 * 60 * 1000));
  app.use(['/api/auth/login', '/api/auth/password'], limit('authlogin', 15, 15 * 60 * 1000));
  app.use('/api/altra-ai-chat', limit('chat', 20, 60 * 1000));
  app.use('/api/bot/', limit('botchat', 40, 60 * 1000));
  app.use(/^\/api\/workspaces\/[^/]+\/test$/, limit('wstest', 20, 60 * 1000));
  app.use(['/api/zenova-lead', '/api/career', '/api/register'], limit('forms', 8, 10 * 60 * 1000));
  app.use(['/api/pay', '/api/paystack/init', '/api/billing/checkout'], limit('pay', 12, 10 * 60 * 1000));
  app.use(['/api/generate-image', '/api/generate-video'], limit('gen', 20, 10 * 60 * 1000));

  // ---------- 4. Admin protection ----------
  app.use('/api/admin', (req, _res, next) => {
    if (req.query) delete req.query.admin_key; // never accept the password in a URL
    next();
  });

  // ---------- 5. AI chat: no custom system prompts from the browser ----------
  app.post('/api/altra-ai-chat', (req, _res, next) => {
    const b = req.body || {};
    delete b.instruction;
    b.brand = KNOWN_BRANDS.includes(String(b.brand || '').toLowerCase()) ? String(b.brand).toLowerCase() : 'zenova_peaks';
    b.message = String(b.message || '').slice(0, 1000);
    next();
  });

  // ---------- 6. Prices are decided by the server, never by the browser ----------
  function enforcePrice(req, res, next) {
    const b = req.body || {};
    const cur = String(b.currency || 'NGN').toUpperCase();
    if (!['NGN', 'USD'].includes(cur)) return res.status(400).json({ success: false, error: 'Unsupported currency' });
    b.currency = cur;

    const isClick = ['site2', 'click'].includes(String(b.site || '').toLowerCase());
    if (isClick) {
      // ClickPeQR merchant payments may use a custom amount, but can never be tied to a Zenova plan
      const amt = Number(b.amount);
      if (!(amt > 0) || amt > 5000000) return res.status(400).json({ success: false, error: 'Invalid amount' });
      delete b.plan;
      delete b.package;
      b.service = 'ClickPeQR Payment';
      return next();
    }

    const key = String(b.package || b.plan || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
    if ((ctx().SUBSCRIPTION_KEYS || []).includes(key)) {
      return res.status(400).json({ success: false, error: 'Please log in to your dashboard to subscribe to this plan.' });
    }
    const plan = (ctx().PLANS || {})[key];
    if (!plan) return res.status(400).json({ success: false, error: 'Unknown service plan. Please refresh the page and try again.' });
    if (!EMAIL_RE.test(String(b.email || '').trim())) {
      return res.status(400).json({ success: false, error: 'A valid email address is required.' });
    }
    b.package = key;
    b.plan = key;
    b.service = plan.name;
    b.amount = cur === 'USD' ? plan.usd : plan.ngn;
    next();
  }
  app.post(['/api/pay', '/api/paystack/init'], enforcePrice);

  // ---------- 7. Webhooks must be signed ----------
  app.post('/api/paystack-webhook', (req, res, next) => {
    const secret = paystackSecret();
    const sig = String(req.headers['x-paystack-signature'] || '');
    if (!secret || !sig || !req.rawBody) return res.sendStatus(401);
    const hash = crypto.createHmac('sha512', secret).update(req.rawBody).digest('hex');
    if (!safeEqual(hash, sig)) return res.sendStatus(401);
    next();
  });

  app.post('/api/flutterwave-webhook', (req, res, next) => {
    const hash = (env.FLW_SECRET_HASH || '').trim(); // optional: set the same value in the Flutterwave dashboard
    if (hash && !safeEqual(String(req.headers['verif-hash'] || ''), hash)) return res.sendStatus(401);
    next(); // server.js already re-verifies the payment with Flutterwave's API
  });

  let warnedMeta = false;
  app.post(['/webhook', '/api/whatsapp/webhook', '/api/facebook/webhook'], (req, res, next) => {
    const secret = (env.META_APP_SECRET || '').trim();
    if (!secret) {
      if (!warnedMeta) { console.warn('META_APP_SECRET not set: Meta webhook signatures are NOT being checked.'); warnedMeta = true; }
      return next();
    }
    const sig = String(req.headers['x-hub-signature-256'] || '');
    if (!req.rawBody) return res.sendStatus(401);
    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
    if (!safeEqual(sig, expected)) return res.sendStatus(401);
    next();
  });

  // ---------- 9. Real 404s (SEO: no "soft 404" for URLs that do not exist) ----------
  const NOT_FOUND_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page not found | Krishnyansh Zenova Peaks Ltd</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/style.css"></head><body><main class="wrap" style="text-align:center;padding:90px 18px"><h1>Page not found</h1><p class="muted">The page you are looking for does not exist or has moved.</p><p><a class="btn" href="/">Go to Home</a> <a class="btn alt" href="/service.html">View Services</a></p></main></body></html>';

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let p = req.path;
    try { p = decodeURIComponent(p); } catch (e) { return res.status(400).send('Bad request'); }
    if (p === '/' || p.startsWith('/api/') || p.startsWith('/webhook')) return next();
    const rel = path.normalize(p).replace(/^([/\\]*\.\.[/\\])+/, '');
    const found = [path.join(ROOT, rel), path.join(ROOT, 'public', rel)].some(f => {
      try { return f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile(); } catch (e) { return false; }
    });
    if (found) return next();
    res.status(404).set('X-Robots-Tag', 'noindex').type('html').send(NOT_FOUND_HTML);
  });
};
