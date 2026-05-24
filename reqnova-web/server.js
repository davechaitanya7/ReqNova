'use strict';
require('dotenv').config();
/**
 * ReqNova Web Server — Option A
 * Express + sql.js (pure-JS SQLite) + ws WebSocket
 * Run: node server.js  →  http://localhost:4000
 */

const express      = require('express');
const session      = require('express-session');
const cors         = require('cors');
const http         = require('http');
const https        = require('https');
const { URL }      = require('url');
const path         = require('path');
const fs           = require('fs');
const crypto       = require('crypto');
const { v4: uuid } = require('uuid');
const WebSocket    = require('ws');
const initSqlJs    = require('sql.js');

const PORT    = process.env.PORT || 4000;
const DB_FILE = path.join(__dirname, 'reqnova.sqlite');
// ─── DATABASE SETUP (POSTGRESQL & SQLITE SUPPORT) ─────────────
const usePostgres = !!process.env.DATABASE_URL;
let pgPool = null;
let db = null;

if (usePostgres) {
  const pg = require('pg');
  pgPool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false }
  });
  console.log('[DB] Using PostgreSQL Database');
} else {
  console.log('[DB] Using local SQLite WebAssembly Database');
}

const dbBuf = fs.existsSync(DB_FILE) ? fs.readFileSync(DB_FILE) : null;

async function initDb() {
  if (usePostgres) {
    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(100) PRIMARY KEY,
        name VARCHAR(255),
        email VARCHAR(255) UNIQUE,
        password VARCHAR(255),
        avatar VARCHAR(50),
        created_at INTEGER DEFAULT (EXTRACT(EPOCH FROM NOW())::integer),
        subscription_tier VARCHAR(50) DEFAULT 'free',
        stripe_customer_id VARCHAR(255),
        stripe_subscription_id VARCHAR(255),
        subscription_status VARCHAR(50),
        subscription_ends_at TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS collections (
        id VARCHAR(100) PRIMARY KEY,
        user_id VARCHAR(100),
        data TEXT,
        updated_at INTEGER DEFAULT (EXTRACT(EPOCH FROM NOW())::integer)
      );
      CREATE TABLE IF NOT EXISTS environments (
        id VARCHAR(100) PRIMARY KEY,
        user_id VARCHAR(100),
        data TEXT,
        updated_at INTEGER DEFAULT (EXTRACT(EPOCH FROM NOW())::integer)
      );
      CREATE TABLE IF NOT EXISTS globals (
        user_id VARCHAR(100) PRIMARY KEY,
        data TEXT,
        updated_at INTEGER DEFAULT (EXTRACT(EPOCH FROM NOW())::integer)
      );
      CREATE TABLE IF NOT EXISTS history (
        id VARCHAR(100) PRIMARY KEY,
        user_id VARCHAR(100),
        data TEXT,
        created_at INTEGER DEFAULT (EXTRACT(EPOCH FROM NOW())::integer)
      );
      CREATE TABLE IF NOT EXISTS settings (
        user_id VARCHAR(100) PRIMARY KEY,
        data TEXT
      );
      CREATE TABLE IF NOT EXISTS feedbacks (
        id VARCHAR(100) PRIMARY KEY,
        user_id VARCHAR(100),
        name VARCHAR(255),
        email VARCHAR(255),
        category VARCHAR(100),
        message TEXT,
        created_at INTEGER DEFAULT (EXTRACT(EPOCH FROM NOW())::integer)
      );
    `);
    console.log('[DB] PostgreSQL Tables Checked/Created');
  } else {
    const SQL = await initSqlJs();
    db = dbBuf ? new SQL.Database(dbBuf) : new SQL.Database();
    db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT,
        email TEXT UNIQUE,
        password TEXT,
        avatar TEXT,
        created_at INTEGER DEFAULT (strftime('%s','now')),
        subscription_tier TEXT DEFAULT 'free',
        stripe_customer_id TEXT,
        stripe_subscription_id TEXT,
        subscription_status TEXT,
        subscription_ends_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        data TEXT,
        updated_at INTEGER DEFAULT (strftime('%s','now'))
      );
      CREATE TABLE IF NOT EXISTS environments (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        data TEXT,
        updated_at INTEGER DEFAULT (strftime('%s','now'))
      );
      CREATE TABLE IF NOT EXISTS globals (
        user_id TEXT PRIMARY KEY,
        data TEXT,
        updated_at INTEGER DEFAULT (strftime('%s','now'))
      );
      CREATE TABLE IF NOT EXISTS history (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        data TEXT,
        created_at INTEGER DEFAULT (strftime('%s','now'))
      );
      CREATE TABLE IF NOT EXISTS settings (
        user_id TEXT PRIMARY KEY,
        data TEXT
      );
      CREATE TABLE IF NOT EXISTS feedbacks (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        name TEXT,
        email TEXT,
        category TEXT,
        message TEXT,
        created_at INTEGER DEFAULT (strftime('%s','now'))
      );
    `);
    console.log('[DB] SQLite Tables Checked/Created');
  }
}

function saveDb() {
  if (usePostgres) return;
  if (!db) return;
  const data = db.export();
  fs.writeFileSync(DB_FILE, Buffer.from(data));
}

// Auto-save DB every 30 seconds (local SQLite only)
if (!usePostgres) {
  setInterval(saveDb, 30000);
  process.on('SIGINT', () => { saveDb(); process.exit(0); });
  process.on('SIGTERM', () => { saveDb(); process.exit(0); });
}

// ─── SQL CONVERTER (SQLITE -> POSTGRES TRANSLATION) ──────────
function convertSql(sql) {
  let paramIndex = 1;
  let converted = sql.replace(/\?/g, () => `$${paramIndex++}`);
  
  converted = converted.replace(/strftime\s*\(\s*'%s'\s*,\s*'now'\s*\)/gi, "EXTRACT(EPOCH FROM NOW())::integer");
  converted = converted.replace(/datetime\s*\(\s*(\$[0-9]+)\s*,\s*'unixepoch'\s*\)/gi, "TO_TIMESTAMP($1)");
  
  if (converted.toUpperCase().includes('INSERT OR REPLACE INTO COLLECTIONS')) {
    converted = converted.replace(/INSERT OR REPLACE INTO collections/gi, "INSERT INTO collections");
    converted += " ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXTRACT(EPOCH FROM NOW())::integer";
  } else if (converted.toUpperCase().includes('INSERT OR REPLACE INTO ENVIRONMENTS')) {
    converted = converted.replace(/INSERT OR REPLACE INTO environments/gi, "INSERT INTO environments");
    converted += " ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXTRACT(EPOCH FROM NOW())::integer";
  } else if (converted.toUpperCase().includes('INSERT OR REPLACE INTO GLOBALS')) {
    converted = converted.replace(/INSERT OR REPLACE INTO globals/gi, "INSERT INTO globals");
    converted += " ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXTRACT(EPOCH FROM NOW())::integer";
  } else if (converted.toUpperCase().includes('INSERT OR REPLACE INTO SETTINGS')) {
    converted = converted.replace(/INSERT OR REPLACE INTO settings/gi, "INSERT INTO settings");
    converted += " ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data";
  }
  
  converted = converted.replace(/ORDER BY rowid/gi, "ORDER BY id");
  return converted;
}

// ─── DB HELPERS (ASYNC/AWAIT SUPPORT) ─────────────────────────
async function dbGet(sql, params = []) {
  if (usePostgres) {
    const pgSql = convertSql(sql);
    const res = await pgPool.query(pgSql, params);
    return res.rows[0] || null;
  } else {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    if (stmt.step()) { const r = stmt.getAsObject(); stmt.free(); return r; }
    stmt.free(); return null;
  }
}

async function dbAll(sql, params = []) {
  if (usePostgres) {
    const pgSql = convertSql(sql);
    const res = await pgPool.query(pgSql, params);
    return res.rows;
  } else {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }
}

async function dbRun(sql, params = []) {
  if (usePostgres) {
    const pgSql = convertSql(sql);
    await pgPool.query(pgSql, params);
  } else {
    db.run(sql, params);
  }
}

// ─── NODEMAILER SETUP (EMAIL FEEDBACK DISPATCH) ───────────────
const nodemailer = require('nodemailer');
let mailTransporter = null;
if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
  mailTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
  console.log('[SMTP] Feedback Email Transporter Initialized');
} else {
  console.log('[SMTP] Feedback Email Settings Missing (emails will bypass dispatch)');
}

// ─── STRIPE SETUP (PRO UPGRADES) ──────────────────────────────
let stripeClient = null;
if (process.env.STRIPE_SECRET_KEY) {
  stripeClient = require('stripe')(process.env.STRIPE_SECRET_KEY);
  console.log('[Stripe] Integration Enabled');
} else {
  console.log('[Stripe] Settings Missing (billing will bypass dispatch)');
}


// ─── EXPRESS APP ─────────────────────────────────────────────
const app = express();

app.use(cors({ origin: true, credentials: true }));

// Stripe webhook route needs raw body parser, registered BEFORE express.json()
app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripeClient) return res.status(500).send('Stripe not enabled');
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripeClient.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('[Stripe Webhook] Verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    if (event.type === 'customer.subscription.created' || event.type === 'customer.subscription.updated') {
      const subscription = event.data.object;
      const customerId = subscription.customer;
      const status = subscription.status;
      const tier = (status === 'active') ? 'pro' : 'free';
      const endsAt = subscription.current_period_end;
      const endsAtVal = usePostgres ? new Date(endsAt * 1000) : endsAt;

      await dbRun(
        `UPDATE users SET 
          subscription_tier = ?, 
          stripe_subscription_id = ?, 
          subscription_status = ?, 
          subscription_ends_at = ? 
         WHERE stripe_customer_id = ?`,
        [tier, subscription.id, status, endsAtVal, customerId]
      );
      console.log(`[Stripe Webhook] Updated customer ${customerId} to tier ${tier} (status: ${status})`);
    }

    if (event.type === 'customer.subscription.deleted') {
      const subscription = event.data.object;
      await dbRun(
        `UPDATE users SET 
          subscription_tier = 'free', 
          subscription_status = 'canceled' 
         WHERE stripe_subscription_id = ?`,
        [subscription.id]
      );
      console.log(`[Stripe Webhook] Canceled subscription ${subscription.id}`);
    }
  } catch (err) {
    console.error('[Stripe Webhook] DB error:', err);
    return res.status(500).send('Database update failed');
  }

  res.json({ received: true });
});

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const sessionMiddleware = session({
  secret: 'reqnova-super-secret-key-2025',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000, httpOnly: true }
});
app.use(sessionMiddleware);

// ─── AUTH MIDDLEWARE ─────────────────────────────────────────
function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  next();
}

// ─── TIER LIMITS MIDDLEWARE ──────────────────────────────────
async function verifyTierLimits(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Not authenticated' });
  if (req.session.isGuest) return next();

  try {
    const user = await dbGet('SELECT subscription_tier FROM users WHERE id = ?', [req.session.userId]);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (user.subscription_tier === 'pro') {
      return next();
    }

    // Free tier checks
    if (req.method === 'POST' && req.path === '/api/collections') {
      const countRow = await dbGet('SELECT COUNT(*) as cnt FROM collections WHERE user_id = ?', [req.session.userId]);
      if (countRow && countRow.cnt >= 3) {
        return res.status(402).json({
          error: 'Tier limit reached',
          code: 'TIER_LIMIT_EXCEEDED',
          message: 'Free tier is limited to 3 collections. Upgrade to Pro for unlimited sync!'
        });
      }
    }

    if (req.method === 'PUT' && req.path === '/api/collections') {
      const cols = Array.isArray(req.body) ? req.body : [];
      if (cols.length > 3) {
        return res.status(402).json({
          error: 'Tier limit reached',
          code: 'TIER_LIMIT_EXCEEDED',
          message: 'Free tier is limited to 3 collections. Upgrade to Pro for unlimited sync!'
        });
      }
    }

    if (req.method === 'PUT' && req.path === '/api/environments') {
      const envs = Array.isArray(req.body) ? req.body : [];
      if (envs.length > 3) {
        return res.status(402).json({
          error: 'Tier limit reached',
          code: 'TIER_LIMIT_EXCEEDED',
          message: 'Free tier is limited to 3 environments. Upgrade to Pro for unlimited sync!'
        });
      }
    }

    next();
  } catch (err) {
    console.error('[Middleware] Tier verify error:', err);
    next();
  }
}

// ─── AUTH ROUTES ─────────────────────────────────────────────
app.post('/api/auth/signup', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Missing fields' });
  
  try {
    const existing = await dbGet('SELECT id FROM users WHERE email=?', [email]);
    if (existing) return res.status(409).json({ error: 'Email already registered' });
    
    const id     = uuid();
    const hashed = crypto.createHash('sha256').update(password).digest('hex');
    const avatar = name[0].toUpperCase();
    
    await dbRun('INSERT INTO users(id,name,email,password,avatar,subscription_tier) VALUES(?,?,?,?,?,?)', [id,name,email,hashed,avatar,'free']);
    saveDb();
    
    req.session.userId = id;
    req.session.userName = name;
    res.json({ ok: true, user: { id, name, email, avatar, subscription_tier: 'free' } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/signin', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Missing fields' });
  
  try {
    const hashed = crypto.createHash('sha256').update(password).digest('hex');
    const user = await dbGet('SELECT * FROM users WHERE email=? AND password=?', [email, hashed]);
    if (!user) return res.status(401).json({ error: 'Invalid email or password' });
    
    req.session.userId = user.id;
    req.session.userName = user.name;
    res.json({ ok: true, user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar, subscription_tier: user.subscription_tier || 'free' } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/guest', (req, res) => {
  req.session.userId   = 'guest_' + Date.now();
  req.session.userName = 'Guest';
  req.session.isGuest  = true;
  res.json({ ok: true, user: { id: req.session.userId, name: 'Guest', email: '', avatar: 'G', guest: true, subscription_tier: 'free' } });
});

app.get('/api/auth/me', async (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  if (req.session.isGuest) return res.json({ user: { id: req.session.userId, name: 'Guest', email: '', avatar: 'G', guest: true, subscription_tier: 'free' } });
  
  try {
    const user = await dbGet('SELECT id,name,email,avatar,subscription_tier,subscription_status FROM users WHERE id=?', [req.session.userId]);
    res.json({ user: user || null });
  } catch (err) {
    res.json({ user: null });
  }
});

app.post('/api/auth/signout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// ─── COLLECTIONS ─────────────────────────────────────────────
app.get('/api/collections', requireAuth, async (req, res) => {
  try {
    const rows = await dbAll('SELECT data FROM collections WHERE user_id=? ORDER BY rowid', [req.session.userId]);
    res.json(rows.map(r => JSON.parse(r.data)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/collections', requireAuth, verifyTierLimits, async (req, res) => {
  const col = req.body;
  if (!col.id) col.id = 'col_' + Date.now();
  
  try {
    await dbRun('INSERT OR REPLACE INTO collections(id,user_id,data,updated_at) VALUES(?,?,?,strftime(\'%s\',\'now\'))',
      [col.id, req.session.userId, JSON.stringify(col)]);
    saveDb();
    res.json({ ok: true, id: col.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/collections/:id', requireAuth, async (req, res) => {
  const col = { ...req.body, id: req.params.id };
  try {
    await dbRun('INSERT OR REPLACE INTO collections(id,user_id,data,updated_at) VALUES(?,?,?,strftime(\'%s\',\'now\'))',
      [col.id, req.session.userId, JSON.stringify(col)]);
    saveDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/collections/:id', requireAuth, async (req, res) => {
  try {
    await dbRun('DELETE FROM collections WHERE id=? AND user_id=?', [req.params.id, req.session.userId]);
    saveDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bulk replace all collections (used by app on save)
app.put('/api/collections', requireAuth, verifyTierLimits, async (req, res) => {
  const cols = Array.isArray(req.body) ? req.body : [];
  try {
    await dbRun('DELETE FROM collections WHERE user_id=?', [req.session.userId]);
    for (const col of cols) {
      if (!col.id) col.id = 'col_' + Date.now();
      await dbRun('INSERT INTO collections(id,user_id,data) VALUES(?,?,?)',
        [col.id, req.session.userId, JSON.stringify(col)]);
    }
    saveDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ENVIRONMENTS ─────────────────────────────────────────────
app.get('/api/environments', requireAuth, async (req, res) => {
  try {
    const rows = await dbAll('SELECT data FROM environments WHERE user_id=? ORDER BY rowid', [req.session.userId]);
    res.json(rows.map(r => JSON.parse(r.data)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/environments', requireAuth, verifyTierLimits, async (req, res) => {
  const envs = Array.isArray(req.body) ? req.body : [];
  try {
    await dbRun('DELETE FROM environments WHERE user_id=?', [req.session.userId]);
    for (const env of envs) {
      if (!env.id) env.id = 'env_' + Date.now();
      await dbRun('INSERT INTO environments(id,user_id,data) VALUES(?,?,?)',
        [env.id, req.session.userId, JSON.stringify(env)]);
    }
    saveDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GLOBALS  (broadcast via WebSocket when changed) ─────────
app.get('/api/globals', requireAuth, async (req, res) => {
  try {
    const row = await dbGet('SELECT data FROM globals WHERE user_id=?', [req.session.userId]);
    res.json(row ? JSON.parse(row.data) : []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/globals', requireAuth, async (req, res) => {
  const globals = Array.isArray(req.body) ? req.body : [];
  try {
    await dbRun('INSERT OR REPLACE INTO globals(user_id,data,updated_at) VALUES(?,?,strftime(\'%s\',\'now\'))',
      [req.session.userId, JSON.stringify(globals)]);
    saveDb();
    // Broadcast to all WS clients of this user
    broadcastToUser(req.session.userId, { type: 'globals-update', data: globals });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── HISTORY ─────────────────────────────────────────────────
app.get('/api/history', requireAuth, async (req, res) => {
  try {
    const rows = await dbAll('SELECT data FROM history WHERE user_id=? ORDER BY created_at DESC LIMIT 100', [req.session.userId]);
    res.json(rows.map(r => JSON.parse(r.data)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/history', requireAuth, async (req, res) => {
  const entry = req.body;
  if (!entry.id) entry.id = 'h_' + Date.now();
  try {
    await dbRun('INSERT INTO history(id,user_id,data) VALUES(?,?,?)',
      [entry.id, req.session.userId, JSON.stringify(entry)]);
    // Keep only last 100
    await dbRun('DELETE FROM history WHERE user_id=? AND id NOT IN (SELECT id FROM history WHERE user_id=? ORDER BY created_at DESC LIMIT 100)',
      [req.session.userId, req.session.userId]);
    saveDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/history', requireAuth, async (req, res) => {
  try {
    await dbRun('DELETE FROM history WHERE user_id=?', [req.session.userId]);
    saveDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── SETTINGS ─────────────────────────────────────────────────
app.get('/api/settings', requireAuth, async (req, res) => {
  try {
    const row = await dbGet('SELECT data FROM settings WHERE user_id=?', [req.session.userId]);
    res.json(row ? JSON.parse(row.data) : {});
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/settings', requireAuth, async (req, res) => {
  try {
    await dbRun('INSERT OR REPLACE INTO settings(user_id,data) VALUES(?,?)',
      [req.session.userId, JSON.stringify(req.body)]);
    saveDb();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── FEEDBACK SYSTEM (EMAIL DISPATCH) ────────────────────────
app.post('/api/feedback', async (req, res) => {
  const { name, email, category, message } = req.body;
  if (!message) return res.status(400).json({ error: 'Message is required' });

  const userId = req.session.userId || 'anonymous';
  const id = 'fb_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);

  try {
    await dbRun(
      'INSERT INTO feedbacks(id, user_id, name, email, category, message) VALUES(?,?,?,?,?,?)',
      [id, userId, name || 'Anonymous', email || 'No Email', category || 'General', message]
    );

    const feedbackDest = process.env.FEEDBACK_EMAIL;
    if (mailTransporter && feedbackDest) {
      const mailOptions = {
        from: `"${name || 'ReqNova User'}" <${process.env.SMTP_USER}>`,
        to: feedbackDest,
        replyTo: email || undefined,
        subject: `[ReqNova Feedback] ${category || 'General'} from ${name || 'User'}`,
        text: `Feedback details:\n\nUser ID: ${userId}\nName: ${name || 'Anonymous'}\nEmail: ${email || 'No Email'}\nCategory: ${category || 'General'}\n\nMessage:\n${message}`,
        html: `
          <h3>New ReqNova Feedback Submitted</h3>
          <p><strong>User ID:</strong> ${userId}</p>
          <p><strong>Name:</strong> ${name || 'Anonymous'}</p>
          <p><strong>Email:</strong> ${email || 'No Email'}</p>
          <p><strong>Category:</strong> ${category || 'General'}</p>
          <hr/>
          <p><strong>Message:</strong></p>
          <p style="white-space: pre-wrap; background: #f5f5f5; padding: 15px; border-radius: 4px;">${message.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
        `
      };

      mailTransporter.sendMail(mailOptions, (error, info) => {
        if (error) {
          console.error('[SMTP] Error sending feedback email:', error);
        } else {
          console.log('[SMTP] Feedback email sent:', info.response);
        }
      });
    }

    res.json({ ok: true, message: 'Feedback submitted successfully' });
  } catch (err) {
    console.error('[Feedback] Error handling feedback:', err);
    res.status(500).json({ error: 'Failed to process feedback' });
  }
});

// ─── BILLING SYSTEM (STRIPE REDIRECT) ────────────────────────
app.post('/api/billing/checkout', requireAuth, async (req, res) => {
  if (!stripeClient) {
    return res.status(500).json({ error: 'Billing integration is not configured on this server.' });
  }

  try {
    const user = await dbGet('SELECT email, stripe_customer_id FROM users WHERE id = ?', [req.session.userId]);
    if (!user) return res.status(404).json({ error: 'User not found' });

    let customerId = user.stripe_customer_id;
    if (!customerId) {
      const customer = await stripeClient.customers.create({
        email: user.email,
        metadata: { userId: req.session.userId }
      });
      customerId = customer.id;
      await dbRun('UPDATE users SET stripe_customer_id = ? WHERE id = ?', [customerId, req.session.userId]);
    }

    const session = await stripeClient.checkout.sessions.create({
      customer: customerId,
      payment_method_types: ['card'],
      line_items: [{
        price: process.env.STRIPE_PRO_PRICE_ID,
        quantity: 1
      }],
      mode: 'subscription',
      success_url: `${req.headers.origin || 'http://localhost:4000'}?checkout=success`,
      cancel_url: `${req.headers.origin || 'http://localhost:4000'}?checkout=cancel`,
    });

    res.json({ ok: true, url: session.url });
  } catch (err) {
    console.error('[Stripe] Checkout error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── DIGEST AUTH HELPERS ─────────────────────────────────────
function getDigestChallenge(wwwAuth) {
  if (!wwwAuth) return null;
  if (Array.isArray(wwwAuth)) {
    for (const header of wwwAuth) {
      if (typeof header === 'string' && header.trim().toLowerCase().includes('digest')) {
        return header;
      }
    }
  } else if (typeof wwwAuth === 'string') {
    const lower = wwwAuth.toLowerCase();
    const digestIdx = lower.indexOf('digest');
    if (digestIdx !== -1) {
      return wwwAuth.substring(digestIdx);
    }
  }
  return null;
}

function generateDigestAuth(challenge, method, uri, authData, body) {
  const parseStr = (str) => {
    const result = {};
    const regex = /(\w+)\s*=\s*(?:"([^"]*)"|([^,;\s"'\(\)\[\]\{\}]+))/g;
    let match;
    while ((match = regex.exec(str)) !== null) {
      const key = match[1];
      const val = match[2] !== undefined ? match[2] : match[3];
      result[key] = val;
    }
    return result;
  };

  const digestIdx = challenge.toLowerCase().indexOf('digest');
  if (digestIdx === -1) return null;

  const paramsPart = challenge.substring(digestIdx + 6).trim();
  const parts = parseStr(paramsPart);

  const data = authData || {};
  const user = data.user || '';
  const pass = data.pass || '';

  // Use overrides if provided, otherwise fall back to server values
  const realm = data.realm || parts.realm;
  const nonce = data.nonce || parts.nonce;

  if (!realm || !nonce) return null;

  // Algorithm selection (override → server → default MD5)
  const algo = (data.algorithm || parts.algorithm || 'MD5').toUpperCase();
  let hashAlgo = 'md5';
  if (algo.includes('SHA-256')) hashAlgo = 'sha256';
  else if (algo.includes('SHA-512')) hashAlgo = 'sha512';

  const nc     = data.nc || '00000001';
  const cnonce = data.cnonce || crypto.randomBytes(8).toString('hex');

  // HA1
  let ha1;
  const rawHa1 = `${user}:${realm}:${pass}`;
  if (algo.endsWith('-SESS')) {
    const ha1Prime = crypto.createHash(hashAlgo).update(rawHa1).digest('hex');
    ha1 = crypto.createHash(hashAlgo).update(`${ha1Prime}:${nonce}:${cnonce}`).digest('hex');
  } else {
    ha1 = crypto.createHash(hashAlgo).update(rawHa1).digest('hex');
  }

  // QOP selection
  let selectedQop = '';
  if (data.qop === 'none') {
    selectedQop = '';
  } else if (data.qop) {
    selectedQop = data.qop.toLowerCase();
  } else if (parts.qop) {
    const qops = parts.qop.split(',').map(q => q.trim().toLowerCase());
    if (qops.includes('auth'))      selectedQop = 'auth';
    else if (qops.includes('auth-int')) selectedQop = 'auth-int';
  }

  // HA2
  let ha2;
  if (selectedQop === 'auth-int') {
    const bodyStr  = body || '';
    const bodyHash = crypto.createHash(hashAlgo).update(bodyStr).digest('hex');
    ha2 = crypto.createHash(hashAlgo).update(`${method}:${uri}:${bodyHash}`).digest('hex');
  } else {
    ha2 = crypto.createHash(hashAlgo).update(`${method}:${uri}`).digest('hex');
  }

  // Final response hash
  let response;
  if (selectedQop === 'auth' || selectedQop === 'auth-int') {
    response = crypto.createHash(hashAlgo).update(`${ha1}:${nonce}:${nc}:${cnonce}:${selectedQop}:${ha2}`).digest('hex');
  } else {
    response = crypto.createHash(hashAlgo).update(`${ha1}:${nonce}:${ha2}`).digest('hex');
  }

  let authStr = `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"`;
  if (selectedQop) authStr += `, qop=${selectedQop}, nc=${nc}, cnonce="${cnonce}"`;
  const opaque = data.opaque || parts.opaque;
  if (opaque) authStr += `, opaque="${opaque}"`;
  authStr += `, algorithm=${algo}`;
  return authStr;
}

// ─── HTTP PROXY  (bypasses browser CORS) ─────────────────────
app.post('/api/request', requireAuth, async (req, res) => {
  const opts = req.body;
  const t0 = Date.now();

  function doProxyRequest(reqHeaders, isRetry) {
    return new Promise((resolve, reject) => {
      try {
        const parsedUrl = new URL(opts.url);
        const isHttps   = parsedUrl.protocol === 'https:';
        const lib       = isHttps ? https : http;
        const port      = parsedUrl.port ? parseInt(parsedUrl.port) : (isHttps ? 443 : 80);
        const reqOpts   = {
          hostname: parsedUrl.hostname, port,
          path: parsedUrl.pathname + parsedUrl.search,
          method: (opts.method || 'GET').toUpperCase(),
          headers: reqHeaders,
          rejectUnauthorized: false
        };

        const proxyReq = lib.request(reqOpts, proxyRes => {
          const chunks = [];
          proxyRes.on('data', c => chunks.push(c));
          proxyRes.on('end', () => {
            const body    = Buffer.concat(chunks);
            const elapsed = Date.now() - t0;
            const headers = {};
            Object.entries(proxyRes.headers).forEach(([k, v]) => headers[k] = Array.isArray(v) ? v.join('; ') : v);
            resolve({ statusCode: proxyRes.statusCode, statusMessage: proxyRes.statusMessage || '', headers, body, elapsed });
          });
          proxyRes.on('error', e => reject(e));
        });
        proxyReq.on('error', e => reject(e));

        if (opts.timeout > 0) {
          proxyReq.setTimeout(opts.timeout, () => {
            proxyReq.destroy();
            reject(new Error(`Request timed out after ${(opts.timeout/1000).toFixed(1)}s`));
          });
        }

        if (opts.body) proxyReq.write(opts.body);
        proxyReq.end();
      } catch(e) { reject(e); }
    });
  }

  try {
    const parsedUrl   = new URL(opts.url);
    const reqPath     = parsedUrl.pathname + parsedUrl.search;
    const reqMethod   = (opts.method || 'GET').toUpperCase();
    const initHeaders = Object.assign({}, opts.headers || {});

    // ── Phase 1: initial request ──────────────────────────────
    const phase1 = await doProxyRequest(initHeaders, false);

    // ── Digest Auth challenge-response ───────────────────────
    const isDigest = opts.auth && opts.auth.type === 'digest';
    if (phase1.statusCode === 401 && isDigest && !initHeaders['Authorization']) {
      const challenge = getDigestChallenge(phase1.headers['www-authenticate']);
      if (challenge) {
        const authHeader = generateDigestAuth(challenge, reqMethod, reqPath, opts.auth.data, opts.body);
        if (authHeader) {
          // ── Phase 2: retry with Digest Authorization ─────────
          const retryHeaders = Object.assign({}, initHeaders, { 'Authorization': authHeader });
          const phase2 = await doProxyRequest(retryHeaders, true);
          const bodyStr = phase2.body.toString('utf8');
          return res.json({ ok: true, status: phase2.statusCode, statusText: phase2.statusMessage,
            headers: phase2.headers, body: bodyStr, elapsed: phase2.elapsed, size: phase2.body.length });
        }
      }
    }

    // ── Return phase 1 result as-is (non-digest or no challenge) ─
    const bodyStr = phase1.body.toString('utf8');
    res.json({ ok: true, status: phase1.statusCode, statusText: phase1.statusMessage,
      headers: phase1.headers, body: bodyStr, elapsed: phase1.elapsed, size: phase1.body.length });

  } catch(e) {
    res.json({ ok: false, error: e.message });
  }
});

// ─── HTTP SERVER ─────────────────────────────────────────────
const server = http.createServer(app);

// ─── WEBSOCKET SERVER ────────────────────────────────────────
const wss = new WebSocket.Server({ server });

// Map: userId → Set<WebSocket>
const userConnections = new Map();

// Share express-session with WS
wss.on('connection', (ws, req) => {
  sessionMiddleware(req, {}, () => {
    const userId = req.session?.userId;
    if (!userId) { ws.close(4001, 'Unauthorized'); return; }

    // Register
    if (!userConnections.has(userId)) userConnections.set(userId, new Set());
    userConnections.get(userId).add(ws);
    console.log(`[WS] User ${userId} connected. Total sessions: ${userConnections.get(userId).size}`);

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        // Client can send globals updates too
        if (msg.type === 'globals-update') {
          await dbRun('INSERT OR REPLACE INTO globals(user_id,data,updated_at) VALUES(?,?,strftime(\'%s\',\'now\'))',
            [userId, JSON.stringify(msg.data)]);
          saveDb();
          broadcastToUser(userId, msg, ws); // broadcast to others, not self
        }
      } catch(e) { /* ignore malformed */ }
    });

    ws.on('close', () => {
      const set = userConnections.get(userId);
      if (set) { set.delete(ws); if (!set.size) userConnections.delete(userId); }
      console.log(`[WS] User ${userId} disconnected`);
    });

    // Send current globals on connect (async context)
    (async () => {
      try {
        const globRow = await dbGet('SELECT data FROM globals WHERE user_id=?', [userId]);
        if (globRow && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'globals-update', data: JSON.parse(globRow.data) }));
        }
      } catch (e) {
        console.error('[WS-Init] Error reading globals:', e);
      }
    })();
  });
});

function broadcastToUser(userId, msg, excludeWs = null) {
  const set = userConnections.get(userId);
  if (!set) return;
  const raw = JSON.stringify(msg);
  set.forEach(client => {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(raw);
    }
  });
}

// ─── START ───────────────────────────────────────────────────
(async () => {
  await initDb();
  server.listen(PORT, () => {
    console.log(`\n╔══════════════════════════════════════════╗`);
    console.log(`║  🌊  ReqNova Web Server                  ║`);
    console.log(`║  http://localhost:${PORT}                    ║`);
    console.log(`║  WebSocket: ws://localhost:${PORT}           ║`);
    console.log(`╚══════════════════════════════════════════╝\n`);
  });
})();
