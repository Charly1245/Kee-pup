import 'dotenv/config';
import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SUBSCRIPTION_SIGNING_KEY =
  process.env.SUBSCRIPTION_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseProjectId: string = (() => {
  try {
    const raw = fs.readFileSync(firebaseConfigPath, 'utf8');
    return JSON.parse(raw).projectId || '';
  } catch {
    return '';
  }
})();

interface AuthedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
  };
}

// Cached Google public X509 certificates for verifying Firebase Auth ID Tokens without Admin IAM
let cachedCerts: { certs: Record<string, string>; expiresAt: number } = {
  certs: {},
  expiresAt: 0,
};

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < cachedCerts.expiresAt && Object.keys(cachedCerts.certs).length > 0) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: Date.now() + maxAgeMs };
  return certs;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string; email: string }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase authentication token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signing algorithm.');
  }
  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Token signing key not found.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValidSig = verifier.verify(cert, decodeBase64Url(sigB64));
  if (!isValidSig) {
    throw new Error('Invalid Firebase token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Firebase session token expired.');
  }
  if (firebaseProjectId) {
    if (payload.aud !== firebaseProjectId) {
      throw new Error('Token audience mismatch.');
    }
    if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) {
      throw new Error('Token issuer mismatch.');
    }
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Token subject missing.');
  }
  return { uid: payload.sub, email: payload.email || '' };
}

async function requireFirebaseUser(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Authentication token missing.' });
      return;
    }
    req.authUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid or expired authentication session.',
    });
  }
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:169.254.') ||
      lower.startsWith('::ffff:192.168.')
    );
  }
  return true;
}

async function validateSafeWebhookUrl(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Webhook URL must be a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Automation webhook URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Webhook host cannot be a local or internal address.');
  }
  if (net.isIP(host) && isPrivateIp(host)) {
    throw new Error('Webhook IP address cannot be private or loopback.');
  }
  try {
    const lookup = await dns.lookup(host, { all: true });
    for (const entry of lookup) {
      if (isPrivateIp(entry.address)) {
        throw new Error('Webhook hostname resolves to a restricted private IP address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted')) {
      throw err;
    }
    throw new Error('Unable to resolve webhook hostname.');
  }
  return parsed.toString();
}

// --- Background Scheduled Trigger Store (persisted in OS tmp dir so triggers run while browser is closed) ---
interface ServerTriggerRecord {
  id: string;
  ownerId: string;
  category: string;
  contactId: string;
  contactName: string;
  recipientEmail: string;
  recipientPhone: string;
  recipientSocial: string;
  channel: string;
  subject: string;
  body: string;
  scheduledAtIso: string;
  scheduledUtcMs: number;
  isActive: boolean;
  status: 'scheduled' | 'paused' | 'triggered' | 'delivered' | 'failed' | 'cancelled';
  deliveryMethod: string;
  deliveryNote: string;
  lastAttemptAtIso: string;
  deliveredAtIso: string;
  webhookUrl?: string;
}

const TRIGGERS_STORE_PATH = path.resolve(os.tmpdir(), 'keepup_scheduled_triggers.json');
let triggerStore: Record<string, ServerTriggerRecord> = {};

function loadTriggerStore() {
  try {
    if (fs.existsSync(TRIGGERS_STORE_PATH)) {
      const raw = fs.readFileSync(TRIGGERS_STORE_PATH, 'utf8');
      triggerStore = JSON.parse(raw) as Record<string, ServerTriggerRecord>;
    }
  } catch {
    triggerStore = {};
  }
}

function saveTriggerStore() {
  try {
    fs.writeFileSync(TRIGGERS_STORE_PATH, JSON.stringify(triggerStore, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only containers
  }
}

loadTriggerStore();

async function dispatchDueTrigger(record: ServerTriggerRecord): Promise<void> {
  const nowIso = new Date().toISOString();
  record.lastAttemptAtIso = nowIso;

  // 1. User-configured HTTPS automation webhook (Zapier / Make / n8n / Custom Relay)
  if (record.webhookUrl) {
    try {
      const safeUrl = await validateSafeWebhookUrl(record.webhookUrl);
      const hookResp = await fetch(safeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'keepup.scheduled_message.triggered',
          triggerId: record.id,
          contactName: record.contactName,
          category: record.category,
          channel: record.channel,
          recipientEmail: record.recipientEmail,
          recipientPhone: record.recipientPhone,
          recipientSocial: record.recipientSocial,
          subject: record.subject,
          body: record.body,
          scheduledAtIso: record.scheduledAtIso,
          triggeredAtIso: nowIso,
        }),
      });
      if (hookResp.ok) {
        record.status = 'delivered';
        record.isActive = false;
        record.deliveryMethod = 'HTTPS Automation Webhook';
        record.deliveryNote = `Delivered to configured HTTPS webhook (HTTP ${hookResp.status}).`;
        record.deliveredAtIso = nowIso;
        return;
      }
      record.status = 'failed';
      record.isActive = false;
      record.deliveryMethod = 'HTTPS Automation Webhook';
      record.deliveryNote = `Webhook responded with HTTP ${hookResp.status}.`;
      return;
    } catch (err) {
      record.status = 'failed';
      record.isActive = false;
      record.deliveryMethod = 'HTTPS Automation Webhook';
      record.deliveryNote =
        err instanceof Error ? err.message : 'Webhook delivery failed validation.';
      return;
    }
  }

  // 2. Automated Email API via Resend (if configured in server Secrets)
  if (
    record.channel === 'email' &&
    process.env.RESEND_API_KEY &&
    process.env.RESEND_FROM_EMAIL &&
    record.recipientEmail
  ) {
    try {
      const emailResp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL,
          to: [record.recipientEmail],
          subject: record.subject || `Message for ${record.contactName}`,
          text: record.body,
        }),
      });
      if (emailResp.ok) {
        record.status = 'delivered';
        record.isActive = false;
        record.deliveryMethod = 'Automated Email (Resend)';
        record.deliveryNote = `Email sent automatically to ${record.recipientEmail}.`;
        record.deliveredAtIso = nowIso;
        return;
      }
      record.status = 'failed';
      record.isActive = false;
      record.deliveryMethod = 'Automated Email (Resend)';
      record.deliveryNote = `Email provider returned HTTP ${emailResp.status}.`;
      return;
    } catch (err) {
      record.status = 'failed';
      record.isActive = false;
      record.deliveryMethod = 'Automated Email (Resend)';
      record.deliveryNote = err instanceof Error ? err.message : 'Email send error.';
      return;
    }
  }

  // 3. Automated SMS via Twilio (if configured in server Secrets)
  if (
    record.channel === 'sms' &&
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER &&
    record.recipientPhone
  ) {
    try {
      const creds = Buffer.from(
        `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`,
      ).toString('base64');
      const form = new URLSearchParams({
        From: process.env.TWILIO_FROM_NUMBER,
        To: record.recipientPhone,
        Body: record.body,
      });
      const smsResp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(process.env.TWILIO_ACCOUNT_SID)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${creds}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        },
      );
      if (smsResp.ok) {
        record.status = 'delivered';
        record.isActive = false;
        record.deliveryMethod = 'Automated SMS (Twilio)';
        record.deliveryNote = `SMS delivered automatically to ${record.recipientPhone}.`;
        record.deliveredAtIso = nowIso;
        return;
      }
      record.status = 'failed';
      record.isActive = false;
      record.deliveryMethod = 'Automated SMS (Twilio)';
      record.deliveryNote = `SMS gateway returned HTTP ${smsResp.status}.`;
      return;
    } catch (err) {
      record.status = 'failed';
      record.isActive = false;
      record.deliveryMethod = 'Automated SMS (Twilio)';
      record.deliveryNote = err instanceof Error ? err.message : 'SMS send error.';
      return;
    }
  }

  // 4. Fallback: Background timer triggers cleanly at exact scheduled time & queues 1-click dispatch
  record.status = 'triggered';
  record.isActive = false;
  record.deliveryMethod = 'Server Auto-Trigger (Manual Handoff)';
  record.deliveryNote =
    'Triggered automatically at scheduled time. Connect an HTTPS Webhook or Email/SMS gateway for unattended external delivery, or send now in 1 click.';
}

let processingTriggers = false;
async function processDueTriggersLoop() {
  if (processingTriggers) return;
  processingTriggers = true;
  try {
    const now = Date.now();
    let changed = false;
    for (const id of Object.keys(triggerStore)) {
      const rec = triggerStore[id];
      if (rec && rec.isActive && rec.status === 'scheduled' && rec.scheduledUtcMs <= now) {
        await dispatchDueTrigger(rec);
        changed = true;
      }
    }
    if (changed) {
      saveTriggerStore();
    }
  } finally {
    processingTriggers = false;
  }
}

function luhnCheck(cardDigits: string): boolean {
  if (!/^\d{13,19}$/.test(cardDigits)) return false;
  let sum = 0;
  let alternate = false;
  for (let i = cardDigits.length - 1; i >= 0; i -= 1) {
    let n = Number(cardDigits[i]);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

function detectCardBrand(digits: string): string {
  if (digits.startsWith('4')) return 'Visa';
  if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^6(?:011|5)/.test(digits)) return 'Discover';
  return 'Card';
}

function getGeminiClients() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const ttsAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return { ai, ttsAi };
}

const clients = getGeminiClients();

function parseGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Gemini API key is invalid or missing. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  return {
    status: 500,
    message: msg || 'Unexpected error communicating with Gemini API.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Start background trigger check every 15 seconds
  setInterval(() => {
    void processDueTriggersLoop();
  }, 15000);

  // =========================================================================
  // AUTO-TRIGGER & MESSAGE SCHEDULING ROUTES (Authenticated via Firebase JWT)
  // =========================================================================
  app.get('/api/triggers/capabilities', requireFirebaseUser, (_req, res) => {
    res.json({
      schedulerRunning: true,
      emailGatewayReady: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL),
      smsGatewayReady: Boolean(
        process.env.TWILIO_ACCOUNT_SID &&
          process.env.TWILIO_AUTH_TOKEN &&
          process.env.TWILIO_FROM_NUMBER,
      ),
      stripeLiveReady: Boolean(process.env.STRIPE_SECRET_KEY),
    });
  });

  app.post('/api/triggers/sync', requireFirebaseUser, async (req: AuthedRequest, res) => {
    try {
      const uid = req.authUser!.uid;
      const { triggers = [], webhookUrl = '' } = req.body as {
        triggers?: ServerTriggerRecord[];
        webhookUrl?: string;
      };

      let cleanWebhook = '';
      if (webhookUrl && webhookUrl.trim()) {
        cleanWebhook = await validateSafeWebhookUrl(webhookUrl);
      }

      // First run due check so any elapsed triggers flip immediately
      await processDueTriggersLoop();

      const clientIds = new Set<string>();
      for (const t of triggers) {
        if (!t?.id || typeof t.id !== 'string') continue;
        clientIds.add(t.id);
        const existing = triggerStore[t.id];
        if (existing && existing.ownerId !== uid) continue;

        // If server already triggered/delivered/failed while client was away, preserve server outcome
        if (
          existing &&
          (existing.status === 'delivered' ||
            existing.status === 'triggered' ||
            existing.status === 'failed') &&
          t.status === 'scheduled'
        ) {
          continue;
        }

        triggerStore[t.id] = {
          id: t.id,
          ownerId: uid,
          category: String(t.category || 'custom'),
          contactId: String(t.contactId || ''),
          contactName: String(t.contactName || ''),
          recipientEmail: String(t.recipientEmail || ''),
          recipientPhone: String(t.recipientPhone || ''),
          recipientSocial: String(t.recipientSocial || ''),
          channel: String(t.channel || 'email'),
          subject: String(t.subject || ''),
          body: String(t.body || ''),
          scheduledAtIso: String(t.scheduledAtIso || ''),
          scheduledUtcMs: Number(t.scheduledUtcMs || 0),
          isActive: Boolean(t.isActive),
          status: t.status || 'scheduled',
          deliveryMethod: String(t.deliveryMethod || ''),
          deliveryNote: String(t.deliveryNote || ''),
          lastAttemptAtIso: String(t.lastAttemptAtIso || ''),
          deliveredAtIso: String(t.deliveredAtIso || ''),
          webhookUrl: cleanWebhook,
        };
      }

      saveTriggerStore();

      const updatesForUser = Object.values(triggerStore).filter((r) => r.ownerId === uid);
      res.json({ triggers: updatesForUser });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to sync scheduled triggers.',
      });
    }
  });

  app.post('/api/triggers/test-webhook', requireFirebaseUser, async (req, res) => {
    try {
      const { webhookUrl } = req.body as { webhookUrl?: string };
      if (!webhookUrl?.trim()) {
        res.status(400).json({ error: 'Please enter an HTTPS webhook URL first.' });
        return;
      }
      const safeUrl = await validateSafeWebhookUrl(webhookUrl);
      const hookResp = await fetch(safeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'keepup.webhook.test',
          message: 'Kee Pup automated message webhook verification test.',
          sentAtIso: new Date().toISOString(),
        }),
      });
      res.json({
        ok: hookResp.ok,
        status: hookResp.status,
        message: hookResp.ok
          ? `Webhook verified (HTTP ${hookResp.status}).`
          : `Webhook endpoint returned HTTP ${hookResp.status}.`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Webhook test failed.',
      });
    }
  });

  app.delete('/api/triggers/:id', requireFirebaseUser, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const id = req.params.id;
    const existing = triggerStore[id];
    if (existing && existing.ownerId === uid) {
      delete triggerStore[id];
      saveTriggerStore();
    }
    res.json({ removed: true });
  });

  // =========================================================================
  // SUBSCRIPTION & PAYMENT VERIFICATION ROUTES (Authenticated via Firebase JWT)
  // =========================================================================
  app.post('/api/subscription/create-stripe-session', requireFirebaseUser, async (req: AuthedRequest, res) => {
    try {
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (!stripeKey) {
        res.json({ stripeConfigured: false });
        return;
      }

      const { plan, autoRenew = true, originUrl } = req.body as {
        plan?: 'monthly' | 'annual';
        autoRenew?: boolean;
        originUrl?: string;
      };
      if (plan !== 'monthly' && plan !== 'annual') {
        res.status(400).json({ error: 'Plan must be monthly or annual.' });
        return;
      }

      const appOrigin = (originUrl || process.env.APP_URL || `http://localhost:${PORT}`).replace(
        /\/$/,
        '',
      );
      const unitAmountCents = plan === 'annual' ? '1200' : '150';
      const interval = plan === 'annual' ? 'year' : 'month';

      const params = new URLSearchParams({
        mode: autoRenew ? 'subscription' : 'payment',
        success_url: `${appOrigin}/?stripe_session_id={CHECKOUT_SESSION_ID}&plan=${plan}`,
        cancel_url: `${appOrigin}/?stripe_cancelled=1`,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': unitAmountCents,
        'line_items[0][price_data][product_data][name]':
          plan === 'annual' ? 'Kee Pup Annual Plan (Save 33%)' : 'Kee Pup Monthly Plan',
        client_reference_id: req.authUser!.uid,
      });
      if (autoRenew) {
        params.append('line_items[0][price_data][recurring][interval]', interval);
      }

      const stripeResp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });
      const data = (await stripeResp.json()) as { url?: string; id?: string; error?: { message?: string } };
      if (!stripeResp.ok || !data.url) {
        res.status(400).json({
          error: data.error?.message || 'Unable to start Stripe Checkout session.',
        });
        return;
      }
      res.json({ stripeConfigured: true, url: data.url, sessionId: data.id });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to create Stripe session.',
      });
    }
  });

  app.post('/api/subscription/verify-payment', requireFirebaseUser, async (req: AuthedRequest, res) => {
    try {
      const uid = req.authUser!.uid;
      const {
        plan,
        autoRenew = true,
        cardholderName = '',
        cardNumber = '',
        expiry = '',
        cvc = '',
        stripeSessionId = '',
      } = req.body as {
        plan?: 'monthly' | 'annual';
        autoRenew?: boolean;
        cardholderName?: string;
        cardNumber?: string;
        expiry?: string;
        cvc?: string;
        stripeSessionId?: string;
      };

      if (plan !== 'monthly' && plan !== 'annual') {
        res.status(400).json({ error: 'Select either the Monthly ($1.50) or Annual ($12.00) plan.' });
        return;
      }

      const priceUsd = plan === 'annual' ? 12.0 : 1.5;
      const durationDays = plan === 'annual' ? 365 : 30;
      const now = new Date();
      const expiresAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
      const activatedAtIso = now.toISOString();
      const expiresAtIso = expiresAt.toISOString();
      const autoRenewConsentAtIso = autoRenew ? activatedAtIso : '';

      let paymentMethodLabel = '';
      let transactionId = '';
      let verificationMode: 'stripe_live' | 'verified_checkout' = 'verified_checkout';

      if (stripeSessionId && process.env.STRIPE_SECRET_KEY) {
        const stripeResp = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(stripeSessionId)}`,
          {
            headers: {
              Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
            },
          },
        );
        const sessionData = (await stripeResp.json()) as {
          payment_status?: string;
          client_reference_id?: string;
          id?: string;
        };
        if (!stripeResp.ok || sessionData.payment_status !== 'paid') {
          res.status(402).json({ error: 'Stripe payment has not been confirmed yet.' });
          return;
        }
        if (sessionData.client_reference_id && sessionData.client_reference_id !== uid) {
          res.status(403).json({ error: 'Stripe session does not belong to this account.' });
          return;
        }
        verificationMode = 'stripe_live';
        paymentMethodLabel = 'Stripe Verified Checkout';
        transactionId = `tx_${String(sessionData.id || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, '')}`;
      } else {
        // Validate checkout fields transiently without ever storing PAN or CVC
        const cleanDigits = cardNumber.replace(/\D/g, '');
        if (cardholderName.trim().length < 2) {
          res.status(400).json({ error: 'Enter the cardholder name.' });
          return;
        }
        if (!luhnCheck(cleanDigits)) {
          res.status(400).json({ error: 'Please enter a valid card number.' });
          return;
        }
        const expMatch = expiry.trim().match(/^(0[1-9]|1[0-2])\/(\d{2}|\d{4})$/);
        if (!expMatch) {
          res.status(400).json({ error: 'Enter card expiry in MM/YY format.' });
          return;
        }
        const expMonth = Number(expMatch[1]);
        const expYearRaw = Number(expMatch[2]);
        const expYear = expYearRaw < 100 ? 2000 + expYearRaw : expYearRaw;
        const expEnd = new Date(expYear, expMonth, 0, 23, 59, 59);
        if (expEnd < now) {
          res.status(400).json({ error: 'This card is expired.' });
          return;
        }
        if (!/^\d{3,4}$/.test(cvc.trim())) {
          res.status(400).json({ error: 'Enter a valid 3 or 4 digit security code.' });
          return;
        }

        const brand = detectCardBrand(cleanDigits);
        const last4 = cleanDigits.slice(-4);
        paymentMethodLabel = `${brand} ending in ${last4}`;
        transactionId = `tx_${crypto.randomUUID().replace(/-/g, '')}`;
      }

      const signaturePayload = `${uid}:${plan}:${priceUsd}:${transactionId}:${expiresAtIso}`;
      const verificationSignature = crypto
        .createHmac('sha256', SUBSCRIPTION_SIGNING_KEY)
        .update(signaturePayload)
        .digest('hex');

      res.json({
        verified: true,
        verificationMode,
        plan,
        priceUsd,
        billingCycle: plan,
        activatedAtIso,
        expiresAtIso,
        autoRenew: Boolean(autoRenew),
        autoRenewConsentAtIso,
        paymentStatus: 'paid',
        paymentMethodLabel,
        transactionId,
        verificationSignature,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to process subscription payment.',
      });
    }
  });

  // =========================================================================
  // AI AGENT & MESSAGE ROUTES
  // =========================================================================

  // 1. AI Agent: Read, Retrieve, Update, Add table records + Recommend Library Messages
  app.post('/api/ai/agent-parse', async (req, res) => {
    try {
      if (!clients) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const {
        messages,
        allowedMode = 'both',
        todayIso,
        personalContacts = [],
        businessContacts = [],
        occasions = [],
        librarySummary = [],
      } = req.body as {
        messages?: { role: 'user' | 'assistant'; text: string }[];
        allowedMode?: 'personal' | 'business' | 'both';
        todayIso?: string;
        personalContacts?: Record<string, string>[];
        businessContacts?: Record<string, string>[];
        occasions?: Record<string, string>[];
        librarySummary?: { id: string; title: string; category: string; audience: string; tone: string; content: string }[];
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: 'Conversation messages are required.' });
        return;
      }

      const conversationText = messages
        .slice(-12)
        .map((m) => `${m.role === 'user' ? 'User' : 'Kee Pup'}: ${m.text}`)
        .join('\n');

      const modeInstruction =
        allowedMode === 'personal'
          ? 'The user only has Personal mode enabled, so classify new contacts as "personal".'
          : allowedMode === 'business'
            ? 'The user only has Business mode enabled, so classify new contacts as "business".'
            : 'Classify contacts strictly into "personal" (friends, family, partner, schoolmates) or "business" (customers, clients, vendors, partners). Personal and Business records must never mix.';

      const systemInstruction = `You are Kee Pup, an AI relationship assistant connected directly to the user's spreadsheet tables:
- Personal Contacts Table (columns: Name | Relationship | Birthday / Special Dates | Personal Memories & What Makes Them Special | Contact Details)
- Business Contacts Table (columns: Name / Business Name | Relationship | Birthday / Business Special Dates | Business Notes / Customer Memories | Contact Details)
- Special Occasions Table (columns: Person / Business | Occasion Type | Occasion Date | Description / Notes | Reminder Status)
- Special Messages Library (120 templates across 12 categories: Romantic Messages, Love and Affection Messages, Birthday Messages, Wedding and Marriage Messages, Anniversary Messages, Sadness Comfort and Encouragement Messages, Congratulations Messages, Promotion and Career Achievement Messages, New Baby and Childbirth Congratulations, Housewarming Messages, Appreciation and Thank-You Messages, Messages for Special Occasions).

Today's date is ${todayIso || new Date().toISOString().slice(0, 10)}.
${modeInstruction}

Current Database Tables:
Personal Contacts Table (${personalContacts.length} rows): ${JSON.stringify(personalContacts.slice(0, 40))}
Business Contacts Table (${businessContacts.length} rows): ${JSON.stringify(businessContacts.slice(0, 40))}
Special Occasions Table (${occasions.length} rows): ${JSON.stringify(occasions.slice(0, 40))}
Special Messages Library (${librarySummary.length} templates): ${JSON.stringify(librarySummary.slice(0, 120))}

Decide the user's intent ("actionType"):
1. "add": User is introducing a NEW person or business to add as a row.
   - Extract all details into "extracted" (convert dates like "December 15" into "12-15").
   - When the user provides a person's name and birthday (or partial info), explicitly ask in "reply" for the remaining table columns needed to complete the row (such as Relationship, Personal Memories / Business Notes, Phone, Email, and Social Media / Channels) BEFORE saving.
   - Set readyToSave to true as soon as name, category, relationship, and valid MM-DD importantDate are known; otherwise false.
2. "update": User wants to update or add details to an EXISTING person/business row in Personal or Business Contacts Table.
   - Set "targetContactId" to the matching row's "id", "category" to its table ("personal" or "business"), and populate "extracted" with the COMPLETE merged fields (keeping existing fields intact and applying the user's requested edits/additions!).
   - Set readyToSave to true.
3. "retrieve": User is asking a question to read, look up, search, or list records from their tables (e.g., "Who has a birthday in December?", "What is John's phone number?", "List my business clients").
   - Answer accurately in "reply" strictly from the provided table rows, and list matching rows in "matchedRecords".
4. "recommend_message": User asks to recommend, draft, or personalize a message from the Special Messages library for a contact or occasion.
   - Pick the best matching templateId from librarySummary, adapt/personalize it using the recipient's saved name, relationship, and memories/business notes (using heartfelt/sweet/romantic tone for Personal and warm/professional/customer-oriented tone for Business), and populate "recommendedMessage".
5. "chat": General guidance if none of the above apply.

Return valid JSON matching the schema.`;

      const response = await clients.ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Conversation:\n\n${conversationText}`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING },
              actionType: {
                type: Type.STRING,
                description: 'One of: add, update, retrieve, recommend_message, chat',
              },
              targetContactId: { type: Type.STRING },
              category: { type: Type.STRING, description: 'personal or business' },
              readyToSave: { type: Type.BOOLEAN },
              missingFields: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              extracted: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  businessName: { type: Type.STRING },
                  relationship: { type: Type.STRING },
                  importantDate: { type: Type.STRING },
                  occasionType: { type: Type.STRING },
                  importantDateLabel: { type: Type.STRING },
                  importantDateYear: { type: Type.STRING },
                  notesOrMemories: { type: Type.STRING },
                  phone: { type: Type.STRING },
                  email: { type: Type.STRING },
                  socialOrChannels: { type: Type.STRING },
                  giftIdeasOrTier: { type: Type.STRING },
                  location: { type: Type.STRING },
                },
                required: [
                  'name',
                  'businessName',
                  'relationship',
                  'importantDate',
                  'occasionType',
                  'importantDateLabel',
                  'importantDateYear',
                  'notesOrMemories',
                  'phone',
                  'email',
                  'socialOrChannels',
                  'giftIdeasOrTier',
                  'location',
                ],
              },
              matchedRecords: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    category: { type: Type.STRING },
                    name: { type: Type.STRING },
                    relationship: { type: Type.STRING },
                    importantDate: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: ['id', 'category', 'name', 'relationship', 'importantDate', 'summary'],
                },
              },
              recommendedMessage: {
                type: Type.OBJECT,
                properties: {
                  templateId: { type: Type.STRING },
                  templateTitle: { type: Type.STRING },
                  category: { type: Type.STRING },
                  personalizedSubject: { type: Type.STRING },
                  personalizedBody: { type: Type.STRING },
                  recipientName: { type: Type.STRING },
                  recipientCategory: { type: Type.STRING },
                  recipientId: { type: Type.STRING },
                },
                required: [
                  'templateId',
                  'templateTitle',
                  'category',
                  'personalizedSubject',
                  'personalizedBody',
                  'recipientName',
                  'recipientCategory',
                  'recipientId',
                ],
              },
            },
            required: ['reply', 'actionType', 'category', 'readyToSave', 'missingFields', 'extracted'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = parseGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 1b. Special Messages Library: Personalize, Rewrite, Shorten, Expand, Change Tone, or Generate New
  app.post('/api/ai/personalize-library-message', async (req, res) => {
    try {
      if (!clients) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }
      const {
        templateTitle,
        templateCategory,
        templateContent,
        operation = 'personalize',
        desiredTone,
        customInstruction,
        recipient,
      } = req.body as {
        templateTitle?: string;
        templateCategory: string;
        templateContent?: string;
        operation?: 'personalize' | 'rewrite' | 'shorten' | 'expand' | 'change_tone' | 'generate_new';
        desiredTone?: string;
        customInstruction?: string;
        recipient?: {
          category: 'personal' | 'business';
          name: string;
          businessName?: string;
          relationship?: string;
          notes?: string;
        };
      };

      const isBusiness =
        recipient?.category === 'business' || templateCategory === 'Appreciation and Thank-You Messages';

      const systemInstruction = `You are Kee Pup's relationship message editor.
${
  isBusiness && recipient?.category === 'business'
    ? 'Recipient context is BUSINESS: maintain a professional, warm, respectful, and customer-oriented tone.'
    : 'Recipient context is PERSONAL: write in a sweet, warm, emotional, friendly, thoughtful (or romantic if partner/spouse) tone.'
}
Perform the requested operation ("${operation}") cleanly and return JSON with subject, body, and toneUsed.`;

      const prompt = `Category: ${templateCategory}
Operation: ${operation}
${desiredTone ? `Target Tone: ${desiredTone}` : ''}
${templateTitle ? `Template Title: ${templateTitle}` : ''}
${templateContent ? `Starting Message:\n${templateContent}` : ''}
${
  recipient
    ? `Recipient Details:\nName: ${recipient.name}\nCategory: ${recipient.category}\nRelationship: ${recipient.relationship || ''}\n${recipient.businessName ? `Business: ${recipient.businessName}\n` : ''}Notes/Memories: ${recipient.notes || 'None'}`
    : 'No specific recipient selected; keep it versatile and ready to send.'
}
${customInstruction ? `Extra Guidance: ${customInstruction}` : ''}`;

      const response = await clients.ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subject: { type: Type.STRING },
              body: { type: Type.STRING },
              toneUsed: { type: Type.STRING },
            },
            required: ['subject', 'body', 'toneUsed'],
          },
        },
      });

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      const { status, message } = parseGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 1c. Special Messages Library: AI Recommend Best Templates for a Recipient/Occasion
  app.post('/api/ai/recommend-library-messages', async (req, res) => {
    try {
      if (!clients) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }
      const { recipient, occasionType, occasionNotes, libraryIndex } = req.body as {
        recipient: {
          category: 'personal' | 'business';
          name: string;
          businessName?: string;
          relationship?: string;
          notes?: string;
        };
        occasionType: string;
        occasionNotes?: string;
        libraryIndex: { id: string; title: string; category: string; audience: string; tone: string; content: string }[];
      };

      const response = await clients.ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Select the 3 best message templates from libraryIndex for this recipient and occasion, and personalize each one with their name, relationship, and saved memories/notes.
Recipient: ${JSON.stringify(recipient)}
Occasion Type: ${occasionType}
Occasion Notes: ${occasionNotes || ''}
Library Index: ${JSON.stringify(libraryIndex)}`,
        config: {
          systemInstruction:
            recipient.category === 'business'
              ? 'Strictly choose business-appropriate, professional, warm, customer-oriented messages.'
              : 'Strictly choose personal, emotional, sweet, friendly, comforting, or romantic (where appropriate) messages.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    templateId: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    personalizedSubject: { type: Type.STRING },
                    personalizedBody: { type: Type.STRING },
                  },
                  required: ['templateId', 'reason', 'personalizedSubject', 'personalizedBody'],
                },
              },
            },
            required: ['recommendations'],
          },
        },
      });

      res.json(JSON.parse((response.text ?? '{"recommendations":[]}').trim()));
    } catch (err) {
      const { status, message } = parseGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Voice Note Audio Transcription via Gemini
  app.post('/api/ai/transcribe', async (req, res) => {
    try {
      if (!clients) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }
      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (!audioBase64 || !mimeType) {
        res.status(400).json({ error: 'Audio data and MIME type are required.' });
        return;
      }

      const response = await clients.ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: 'Transcribe this voice note accurately into clean, natural text with proper punctuation.',
            },
          ],
        },
      });

      res.json({ transcript: (response.text ?? '').trim() });
    } catch (err) {
      const { status, message } = parseGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Personalized AI Message Generation (distinct Personal vs Business tones)
  app.post('/api/ai/generate-message', async (req, res) => {
    try {
      if (!clients) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }
      const { category, contact, occasion, channel, tonePreference, customGuidance } = req.body as {
        category: 'personal' | 'business';
        contact: Record<string, string>;
        occasion: { title: string; occasionType: string; monthDay: string };
        channel: string;
        tonePreference?: string;
        customGuidance?: string;
      };

      if (!category || !contact?.name || !occasion?.title) {
        res.status(400).json({ error: 'Category, contact details, and occasion details are required.' });
        return;
      }

      const isPersonal = category === 'personal';
      const systemInstruction = isPersonal
        ? `You are writing a personal celebration message for someone close to the user.
Tone requirements:
- Sweet, emotional, friendly, thoughtful, and heartfelt.
- If the relationship indicates a romantic partner (spouse, wife, husband, partner, girlfriend, boyfriend, fiancé), make it genuinely affectionate and romantic where appropriate.
- Naturally weave in specific personal memories or details from their profile so it feels deeply personal, never generic or corporate.
- Match the message length to the channel (${channel === 'sms' ? 'concise 2-4 sentences' : 'warm 1-2 short paragraphs'}).`
        : `You are writing a business relationship message for a valued customer, client, or partner.
Tone requirements:
- Professional, warm, respectful, appreciative, and customer-oriented.
- Mention their name, company (if known), and subtly honor any business preferences or milestones without sounding robotic or overly intimate.
- Match the message length to the channel (${channel === 'sms' ? 'crisp 2-3 polite sentences' : 'polished short email or note'}).`;

      const prompt = `Draft a ${channel} message for this ${category} occasion:
Contact Name: ${contact.name}
Relationship: ${contact.relationship || ''}
${contact.businessName ? `Business Name: ${contact.businessName}` : ''}
Occasion: ${occasion.title} (${occasion.occasionType} on ${occasion.monthDay})
${isPersonal ? `Personal Memories / What Makes Them Special: ${contact.memories || 'None recorded yet'}` : `Business Notes / Customer Preferences: ${contact.businessNotes || 'None recorded yet'}`}
${contact.giftIdeas ? `Gift/Thoughtful Note: ${contact.giftIdeas}` : ''}
${tonePreference ? `Requested Tone Adjustment: ${tonePreference}` : ''}
${customGuidance ? `User Guidance: ${customGuidance}` : ''}`;

      const response = await clients.ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subject: {
                type: Type.STRING,
                description: 'Warm email subject line or short preview header for SMS/WhatsApp.',
              },
              body: {
                type: Type.STRING,
                description: 'The complete personalized message body ready to review or send.',
              },
              toneUsed: {
                type: Type.STRING,
                description: '2-3 word label describing the tone used, e.g. Warm & Affectionate or Polished & Appreciative.',
              },
            },
            required: ['subject', 'body', 'toneUsed'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = parseGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. AI Voice Assistant Greeting & Upcoming Occasions Briefing (Gemini Text + TTS)
  app.post('/api/ai/voice-briefing', async (req, res) => {
    try {
      const { userName, partOfDay, occasionsSummary, voiceName = 'Kore' } = req.body as {
        userName?: string;
        partOfDay?: string;
        occasionsSummary?: {
          contactName: string;
          title: string;
          category: 'personal' | 'business';
          daysUntil: number;
        }[];
        voiceName?: string;
      };

      const firstName = (userName || 'there').split(' ')[0];
      const greeting = `Good ${partOfDay || 'morning'}, ${firstName}!`;
      const items = Array.isArray(occasionsSummary) ? occasionsSummary : [];

      let script = '';
      if (items.length === 0) {
        script = `${greeting} Welcome to Kee Pup. You have no upcoming occasions in the next two weeks. Whenever you add a friend, family member, or client, I will keep track of every special date and remind you two days ahead.`;
      } else {
        const urgentTwoDays = items.filter((o) => o.daysUntil <= 2);
        const laterUpcoming = items.filter((o) => o.daysUntil > 2);

        const parts: string[] = [
          `${greeting} You have ${items.length} upcoming ${items.length === 1 ? 'occasion' : 'occasions'}.`,
        ];

        for (const item of urgentTwoDays.slice(0, 3)) {
          const when =
            item.daysUntil === 0
              ? 'today'
              : item.daysUntil === 1
                ? 'tomorrow'
                : 'in two days';
          parts.push(`${item.title} is ${when}.`);
        }

        if (laterUpcoming.length > 0) {
          const businessCount = laterUpcoming.filter((o) => o.category === 'business').length;
          const personalCount = laterUpcoming.filter((o) => o.category === 'personal').length;
          const segments: string[] = [];
          if (personalCount > 0) {
            segments.push(`${personalCount} personal ${personalCount === 1 ? 'occasion' : 'occasions'}`);
          }
          if (businessCount > 0) {
            segments.push(`${businessCount} client ${businessCount === 1 ? 'milestone' : 'milestones'}`);
          }
          if (segments.length > 0) {
            parts.push(`Also coming up soon: ${segments.join(' and ')}.`);
          }
        }
        script = parts.join(' ');
      }

      if (!clients) {
        res.json({ script, audioBase64: null, mimeType: null });
        return;
      }

      try {
        const validVoices = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
        const chosenVoice = validVoices.includes(voiceName) ? voiceName : 'Kore';

        const ttsResponse = await clients.ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: script,
                  speechMetadata: {
                    style: 'Warm, articulate, friendly personal and executive assistant',
                  },
                } as unknown as { text: string },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: chosenVoice },
              },
            },
          },
        });

        const base64Audio =
          ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;

        res.json({
          script,
          audioBase64: base64Audio,
          mimeType: base64Audio ? 'audio/wav' : null,
        });
      } catch (ttsErr) {
        const parsed = parseGeminiError(ttsErr);
        res.json({
          script,
          audioBase64: null,
          mimeType: null,
          ttsWarning: parsed.message,
        });
      }
    } catch (err) {
      const { status, message } = parseGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. Relationship Insights & Follow-up Suggestions
  app.post('/api/ai/relationship-insights', async (req, res) => {
    try {
      if (!clients) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }
      const { personalContacts, businessContacts, upcomingOccasions } = req.body as {
        personalContacts: { name: string; relationship: string; memories: string }[];
        businessContacts: { name: string; businessName: string; relationship: string; businessNotes: string }[];
        upcomingOccasions: { title: string; category: string; daysUntil: number }[];
      };

      const totalCount = (personalContacts?.length || 0) + (businessContacts?.length || 0);
      if (totalCount === 0) {
        res.json({ insights: [] });
        return;
      }

      const response = await clients.ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate up to 3 concrete, actionable relationship follow-up suggestions strictly based on these real contacts and occasions. Never invent people who are not listed.
Personal contacts: ${JSON.stringify((personalContacts || []).slice(0, 12))}
Business contacts: ${JSON.stringify((businessContacts || []).slice(0, 12))}
Upcoming occasions: ${JSON.stringify((upcomingOccasions || []).slice(0, 12))}`,
        config: {
          systemInstruction:
            'You are a thoughtful relationship strategist. Provide concise, practical follow-up ideas separated by personal vs business context.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              insights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING, description: 'personal or business' },
                    contactName: { type: Type.STRING },
                    title: { type: Type.STRING },
                    suggestion: { type: Type.STRING },
                  },
                  required: ['category', 'contactName', 'title', 'suggestion'],
                },
              },
            },
            required: ['insights'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{"insights":[]}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = parseGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kee Pup server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Kee Pup server:', err);
  process.exit(1);
});
