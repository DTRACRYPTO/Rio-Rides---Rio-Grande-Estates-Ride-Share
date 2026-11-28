import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Stripe from 'stripe';
import {WebSocketServer, WebSocket} from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';
const SOLE_DRIVER_EMAIL = 'cynthiapustelak3@gmail.com';

// Initialize Stripe strictly from server-side environment variable
const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
const stripeClient = stripeSecretKey ? new Stripe(stripeSecretKey) : null;

// Ephemeral in-memory HMAC secret for phone verification challenges
const OTP_HMAC_SECRET = process.env.PHONE_OTP_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface FirebaseAppletConfig {
  apiKey?: string;
  projectId?: string;
}

let firebaseWebApiKey = '';
try {
  const cfgRaw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
  const cfg = JSON.parse(cfgRaw) as FirebaseAppletConfig;
  firebaseWebApiKey = cfg.apiKey || '';
} catch {
  firebaseWebApiKey = '';
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseBearerToken(req: express.Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ') || !firebaseWebApiKey) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{localId?: string; email?: string; emailVerified?: boolean}>;
    };
    const u = data.users?.[0];
    if (!u?.localId || !u.email) return null;
    return {
      uid: u.localId,
      email: u.email,
      emailVerified: Boolean(u.emailVerified),
    };
  } catch {
    return null;
  }
}

function normalizeUsPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return null;
}

interface PhoneChallenge {
  codeHash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

const phoneChallenges = new Map<string, PhoneChallenge>();

function hashOtp(uid: string, phone: string, code: string): string {
  return crypto
    .createHmac('sha256', OTP_HMAC_SECRET)
    .update(`${uid}:${phone}:${code}`)
    .digest('hex');
}

type ZoneId = 'veguita' | 'belen' | 'albuquerque';

const ZONE_BASE_PRICES: Record<ZoneId, number> = {
  veguita: 25,
  belen: 55,
  albuquerque: 120,
};

function computeAuthoritativeFare(zone: ZoneId, passengers: number, tipAmount: number) {
  const safePassengers = Math.max(1, Math.min(6, Math.floor(passengers)));
  const safeTip = Math.max(0, Math.min(500, Math.round(tipAmount * 100) / 100));
  const baseFare = ZONE_BASE_PRICES[zone];
  const extraPassengerFee = (safePassengers - 1) * 5;
  const totalFare = Math.round((baseFare + extraPassengerFee + safeTip) * 100) / 100;
  return {baseFare, extraPassengerFee, tipAmount: safeTip, totalFare};
}

interface DriverTelemetry {
  driverId: string;
  driverName: string;
  lat: number;
  lng: number;
  heading: number;
  speedMph: number;
  rideId?: string;
  updatedAt: number;
}

const activeDrivers: Record<string, DriverTelemetry> = {};

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '256kb'}));

  // Public runtime config (scoped browser keys only — never private secrets)
  app.get('/api/public-config', (_req, res) => {
    const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
    res.json({
      googleMapsApiKey: mapsKey,
      stripeConfigured: Boolean(stripeClient),
      paypalRecipient: 'aussiesafexfan@protonmail.com',
      cashAppCashtag: '$Safeth',
      pricing: {
        veguitaBase: 25,
        belenBase: 55,
        albuquerqueBase: 120,
        additionalPassengerFee: 5,
        cashDepositAmount: 10,
      },
    });
  });

  // Authoritative fare quote endpoint
  app.post('/api/rides/quote', (req, res) => {
    const {zone, passengers, tipAmount} = req.body ?? {};
    if (zone !== 'veguita' && zone !== 'belen' && zone !== 'albuquerque') {
      res.status(400).json({error: 'Invalid zone. Must be veguita, belen, or albuquerque.'});
      return;
    }
    const parsedPassengers = Number(passengers ?? 1);
    const parsedTip = Number(tipAmount ?? 0);
    if (!Number.isFinite(parsedPassengers) || !Number.isFinite(parsedTip)) {
      res.status(400).json({error: 'Invalid passenger count or tip amount.'});
      return;
    }
    res.json(computeAuthoritativeFare(zone, parsedPassengers, parsedTip));
  });

  // Stripe Checkout Session for Cash Deposit ($10 secured), Full Card Fare, or Recurring Commuter Pass
  app.post('/api/payments/create-checkout-session', async (req, res) => {
    try {
      const {
        rideId,
        zone,
        passengers,
        tipAmount,
        paymentType,
        planType,
        riderEmail,
        pickupAddress,
        dropoffAddress,
        customAmountDollars,
        splitShareUid,
      } = req.body ?? {};

      if (zone !== 'veguita' && zone !== 'belen' && zone !== 'albuquerque') {
        res.status(400).json({error: 'Invalid ride zone.'});
        return;
      }

      const validZone: ZoneId = zone;
      const fare = computeAuthoritativeFare(validZone, Number(passengers ?? 1), Number(tipAmount ?? 0));
      const isDeposit = paymentType === 'cash_stripe_deposit';
      const isRecurring = paymentType === 'stripe_recurring';
      const isSplitShare = paymentType === 'split_share';
      const parsedCustom = Number(customAmountDollars);
      const boundedSplitAmount =
        isSplitShare && Number.isFinite(parsedCustom) && parsedCustom >= 1 && parsedCustom <= fare.totalFare
          ? Math.round(parsedCustom * 100) / 100
          : null;
      if (isSplitShare && boundedSplitAmount === null) {
        res.status(400).json({error: 'Invalid split share amount.'});
        return;
      }
      const chargeDollars = isDeposit ? 10 : boundedSplitAmount !== null ? boundedSplitAmount : fare.totalFare;
      const originHeader = req.headers.origin || process.env.APP_URL || `http://localhost:${PORT}`;
      const safeOrigin = typeof originHeader === 'string' && /^https?:\/\//.test(originHeader)
        ? originHeader
        : `http://localhost:${PORT}`;

      if (!stripeClient) {
        // Structured notice when STRIPE_SECRET_KEY is not configured in Secrets yet
        res.status(200).json({
          configured: false,
          referenceId: `stripe_pending_${Date.now()}`,
          chargeDollars,
          mode: isRecurring ? 'subscription' : 'payment',
          message:
            'Stripe secret key is not set in environment Secrets yet. Add STRIPE_SECRET_KEY in Settings -> Secrets to open live Stripe Checkout.',
        });
        return;
      }

      if (isRecurring) {
        const weeklyPriceMap: Record<ZoneId, number> = {
          veguita: 9500, // $95/wk unlimited local Veguita / Rio Grande Estates
          belen: 21000, // $210/wk Belen commuter pass
          albuquerque: 45000, // $450/wk Albuquerque commuter pass
        };
        const unitAmount = planType === 'monthly' ? weeklyPriceMap[validZone] * 4 : weeklyPriceMap[validZone];
        const session = await stripeClient.checkout.sessions.create({
          mode: 'subscription',
          customer_email: typeof riderEmail === 'string' ? riderEmail : undefined,
          line_items: [
            {
              price_data: {
                currency: 'usd',
                product_data: {
                  name: `Rio Rides ${validZone.toUpperCase()} Commuter Pass (${planType === 'monthly' ? 'Monthly' : 'Weekly'})`,
                  description: 'Recurring scheduled rides in Veguita, Rio Grande Estates & Valley Corridor',
                },
                unit_amount: unitAmount,
                recurring: {
                  interval: planType === 'monthly' ? 'month' : 'week',
                },
              },
              quantity: 1,
            },
          ],
          metadata: {
            rideId: String(rideId || ''),
            zone: validZone,
            paymentType: 'stripe_recurring',
          },
          success_url: `${safeOrigin}/?stripe_status=success&session_id={CHECKOUT_SESSION_ID}&ride_id=${encodeURIComponent(String(rideId || ''))}`,
          cancel_url: `${safeOrigin}/?stripe_status=cancelled&ride_id=${encodeURIComponent(String(rideId || ''))}`,
        });

        res.json({configured: true, url: session.url, sessionId: session.id, chargeDollars: unitAmount / 100});
        return;
      }

      const splitShareQuery =
        typeof splitShareUid === 'string' && splitShareUid.trim()
          ? `&split_share_uid=${encodeURIComponent(splitShareUid.trim())}`
          : '';

      const session = await stripeClient.checkout.sessions.create({
        mode: 'payment',
        customer_email: typeof riderEmail === 'string' ? riderEmail : undefined,
        line_items: [
          {
            price_data: {
              currency: 'usd',
              product_data: {
                name: isDeposit
                  ? `Rio Rides Cash Ride Security Deposit (${zone})`
                  : isSplitShare
                    ? `Rio Rides Split Fare Share (${zone})`
                    : `Rio Rides Trip (${zone}) + $${fare.tipAmount.toFixed(2)} Driver Tip`,
                description: `${String(pickupAddress || 'Rio Grande Estates')} -> ${String(dropoffAddress || zone)}`,
              },
              unit_amount: Math.round(chargeDollars * 100),
            },
            quantity: 1,
          },
        ],
        metadata: {
          rideId: String(rideId || ''),
          zone,
          paymentType: String(paymentType || 'stripe_card'),
          tipAmount: String(fare.tipAmount),
          splitShareUid: typeof splitShareUid === 'string' ? splitShareUid : '',
        },
        success_url: `${safeOrigin}/?stripe_status=success&session_id={CHECKOUT_SESSION_ID}&ride_id=${encodeURIComponent(String(rideId || ''))}${splitShareQuery}`,
        cancel_url: `${safeOrigin}/?stripe_status=cancelled&ride_id=${encodeURIComponent(String(rideId || ''))}${splitShareQuery}`,
      });

      res.json({configured: true, url: session.url, sessionId: session.id, chargeDollars});
    } catch (err) {
      console.error('Stripe checkout creation failed:', err);
      res.status(500).json({error: 'Unable to initialize Stripe checkout session.'});
    }
  });

  app.get('/api/payments/verify-session', async (req, res) => {
    const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id : '';
    if (!sessionId || !stripeClient) {
      res.status(400).json({verified: false, error: 'Missing session_id or Stripe configuration.'});
      return;
    }
    try {
      const session = await stripeClient.checkout.sessions.retrieve(sessionId);
      res.json({
        verified: session.payment_status === 'paid' || session.status === 'complete',
        paymentStatus: session.payment_status,
        sessionId: session.id,
        rideId: session.metadata?.rideId || '',
      });
    } catch (err) {
      console.error('Stripe verify-session error:', err);
      res.status(500).json({verified: false, error: 'Failed to verify Stripe session.'});
    }
  });

  // Cell phone confirmation OTP endpoints (authenticated Firebase user required)
  app.post('/api/auth/phone/send-code', async (req, res) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({error: 'Sign in with a verified Google account before confirming phone.'});
      return;
    }

    const normalizedPhone = normalizeUsPhone(req.body?.phone);
    if (!normalizedPhone) {
      res.status(400).json({error: 'Enter a valid 10-digit US cell phone number (e.g. 505-555-0199).'});
      return;
    }

    const challengeKey = `${verifiedUser.uid}:${normalizedPhone}`;
    const existingChallenge = phoneChallenges.get(challengeKey);
    if (existingChallenge && Date.now() - existingChallenge.lastSentAt < 20000) {
      res.status(429).json({error: 'Please wait 20 seconds before requesting another verification code.'});
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    phoneChallenges.set(challengeKey, {
      codeHash: hashOtp(verifiedUser.uid, normalizedPhone, code),
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      lastSentAt: Date.now(),
    });

    const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim();

    if (twilioSid && twilioToken && twilioFrom) {
      try {
        const body = new URLSearchParams({
          To: normalizedPhone,
          From: twilioFrom,
          Body: `Rio Rides confirmation code: ${code}. Expires in 10 minutes.`,
        });
        const smsResp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64')}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: body.toString(),
          }
        );
        if (!smsResp.ok) {
          res.status(502).json({error: 'SMS gateway rejected the verification text. Check phone number.'});
          return;
        }
        res.json({sent: true, phone: normalizedPhone, deliveryMode: 'sms'});
        return;
      } catch (err) {
        console.error('Twilio SMS error:', err);
        res.status(502).json({error: 'Unable to send SMS verification right now.'});
        return;
      }
    }

    // Preview/test fallback when SMS gateway secrets are not yet configured
    res.json({
      sent: true,
      phone: normalizedPhone,
      deliveryMode: 'preview_code',
      previewCode: code,
    });
  });

  app.post('/api/auth/phone/verify-code', async (req, res) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({error: 'Authenticated user required.'});
      return;
    }

    const normalizedPhone = normalizeUsPhone(req.body?.phone);
    const submittedCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!normalizedPhone || !/^\d{6}$/.test(submittedCode)) {
      res.status(400).json({error: 'Enter the 6-digit verification code.'});
      return;
    }

    const challengeKey = `${verifiedUser.uid}:${normalizedPhone}`;
    const challenge = phoneChallenges.get(challengeKey);
    if (!challenge || challenge.expiresAt < Date.now()) {
      phoneChallenges.delete(challengeKey);
      res.status(400).json({error: 'Verification code expired. Request a new code.'});
      return;
    }

    if (challenge.attempts >= 5) {
      phoneChallenges.delete(challengeKey);
      res.status(429).json({error: 'Too many invalid attempts. Request a new code.'});
      return;
    }

    challenge.attempts += 1;
    const expectedBuf = Buffer.from(challenge.codeHash, 'hex');
    const actualBuf = Buffer.from(hashOtp(verifiedUser.uid, normalizedPhone, submittedCode), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      res.status(400).json({error: 'Incorrect 6-digit verification code.'});
      return;
    }

    phoneChallenges.delete(challengeKey);
    res.json({
      verified: true,
      phone: normalizedPhone,
      verifiedAt: new Date().toISOString(),
    });
  });

  // Sole-driver passenger refund processor (Stripe live refund when applicable + audit confirmation)
  app.post('/api/payments/refund', async (req, res) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (
      !verifiedUser ||
      !verifiedUser.emailVerified ||
      verifiedUser.email.toLowerCase() !== SOLE_DRIVER_EMAIL.toLowerCase()
    ) {
      res.status(403).json({error: 'Only the authorized Rio Rides driver account may issue refunds.'});
      return;
    }

    const {rideId, amountDollars, paymentMethod, paymentReference, reason} = req.body ?? {};
    const parsedAmount = Number(amountDollars);
    if (
      typeof rideId !== 'string' ||
      !rideId.trim() ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount <= 0 ||
      parsedAmount > 1000
    ) {
      res.status(400).json({error: 'Invalid rideId or refund dollar amount.'});
      return;
    }

    const safeReason =
      typeof reason === 'string' && reason.trim()
        ? reason.trim().slice(0, 400)
        : 'Driver-issued trip refund';
    const refStr = typeof paymentReference === 'string' ? paymentReference.trim() : '';
    const isStripeMethod =
      paymentMethod === 'stripe_card' ||
      paymentMethod === 'cash_stripe_deposit' ||
      paymentMethod === 'stripe_recurring';

    if (stripeClient && isStripeMethod && (refStr.startsWith('cs_') || refStr.startsWith('pi_'))) {
      try {
        let paymentIntentId = refStr.startsWith('pi_') ? refStr : '';
        if (refStr.startsWith('cs_')) {
          const session = await stripeClient.checkout.sessions.retrieve(refStr);
          if (typeof session.payment_intent === 'string') {
            paymentIntentId = session.payment_intent;
          } else if (session.payment_intent && typeof session.payment_intent === 'object') {
            paymentIntentId = session.payment_intent.id;
          }
        }

        if (!paymentIntentId) {
          res.status(400).json({error: 'No Stripe payment intent found on that Checkout session.'});
          return;
        }

        const refund = await stripeClient.refunds.create({
          payment_intent: paymentIntentId,
          amount: Math.round(parsedAmount * 100),
          reason: 'requested_by_customer',
          metadata: {
            rideId: rideId.trim(),
            issuedBy: verifiedUser.email,
            note: safeReason.slice(0, 200),
          },
        });

        res.json({
          ok: true,
          mode: 'stripe',
          refundReference: refund.id,
          stripeStatus: refund.status,
          amountRefunded: refund.amount / 100,
        });
        return;
      } catch (err) {
        console.error('Stripe refund error:', err);
        res.status(502).json({
          error:
            err instanceof Error
              ? `Stripe refund failed: ${err.message}`
              : 'Stripe refund request failed.',
        });
        return;
      }
    }

    // Tracked manual / non-Stripe refund (PayPal, Cash App $Safeth, cash deposit, or Stripe unconfigured)
    res.json({
      ok: true,
      mode: 'tracked',
      refundReference: `rfnd_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      amountRefunded: Math.round(parsedAmount * 100) / 100,
    });
  });

  // Mount Vite middleware in dev or serve static dist in production
  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Real-time WebSocket Server for GPS telemetry, ride status, and encrypted message pings
  const wss = new WebSocketServer({server, path: '/ws'});
  const clientRooms = new Map<WebSocket, string>();

  function broadcast(payload: unknown, room?: string) {
    const serialized = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        if (!room || clientRooms.get(client) === room || clientRooms.get(client) === 'global') {
          client.send(serialized);
        }
      }
    }
  }

  wss.on('connection', (ws) => {
    clientRooms.set(ws, 'global');
    ws.send(
      JSON.stringify({
        type: 'init:telemetry',
        drivers: Object.values(activeDrivers),
        timestamp: Date.now(),
      })
    );

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'room:join' && typeof msg.room === 'string') {
          clientRooms.set(ws, msg.room.slice(0, 128));
          return;
        }

        if (msg.type === 'driver:location' && typeof msg.driverId === 'string') {
          const lat = Number(msg.lat);
          const lng = Number(msg.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
          const telemetry: DriverTelemetry = {
            driverId: String(msg.driverId).slice(0, 128),
            driverName: String(msg.driverName || 'Driver').slice(0, 120),
            lat,
            lng,
            heading: Number.isFinite(Number(msg.heading)) ? Number(msg.heading) : 0,
            speedMph: Number.isFinite(Number(msg.speedMph)) ? Number(msg.speedMph) : 0,
            rideId: typeof msg.rideId === 'string' ? msg.rideId.slice(0, 128) : undefined,
            updatedAt: Date.now(),
          };
          activeDrivers[telemetry.driverId] = telemetry;
          broadcast({type: 'driver:location', telemetry}, telemetry.rideId);
          return;
        }

        if (msg.type === 'ride:event' && typeof msg.rideId === 'string') {
          broadcast(
            {
              type: 'ride:event',
              rideId: String(msg.rideId).slice(0, 128),
              status: String(msg.status || ''),
              message: String(msg.message || '').slice(0, 240),
              timestamp: Date.now(),
            },
            String(msg.rideId).slice(0, 128)
          );
          return;
        }

        if (msg.type === 'chat:signal' && typeof msg.rideId === 'string') {
          broadcast(
            {
              type: 'chat:signal',
              rideId: String(msg.rideId).slice(0, 128),
              senderName: String(msg.senderName || 'Participant').slice(0, 120),
              expiresAtMs: Number(msg.expiresAtMs || 0),
              timestamp: Date.now(),
            },
            String(msg.rideId).slice(0, 128)
          );
          return;
        }

        if (msg.type === 'split:joined' && typeof msg.rideId === 'string') {
          broadcast(
            {
              type: 'split:joined',
              rideId: String(msg.rideId).slice(0, 128),
              riderName: String(msg.riderName || 'Co-Rider').slice(0, 120),
              amountOwed: Number(msg.amountOwed || 0),
              timestamp: Date.now(),
            },
            String(msg.rideId).slice(0, 128)
          );
          return;
        }

        if (msg.type === 'refund:update' && typeof msg.rideId === 'string') {
          broadcast(
            {
              type: 'refund:update',
              rideId: String(msg.rideId).slice(0, 128),
              status: String(msg.status || 'requested').slice(0, 32),
              amountRefunded: Number(msg.amountRefunded || 0),
              message: String(msg.message || '').slice(0, 240),
              timestamp: Date.now(),
            },
            String(msg.rideId).slice(0, 128)
          );
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      clientRooms.delete(ws);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Rio Rides server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
