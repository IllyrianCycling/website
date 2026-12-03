const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const helmet = require('helmet');
const https = require('https');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { Resend } = require('resend');

dotenv.config();

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
  process.exit(1);
});

const {
  NODE_ENV,
  RESEND_API_KEY,
  ADMIN_EMAIL,
  FROM_EMAIL,
  SITE_NAME = 'Illyrian Cycling',
  PORT,
  ALLOWED_ORIGINS = '',
  MUSIC_URL = 'https://github.com/IllyrianCycling/website/releases/download/audio-v1/Between.the.Pines.mp3',
} = process.env;

const isProduction = NODE_ENV === 'production';
const allowedOrigins = ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean);

if (!RESEND_API_KEY) {
  console.error('Missing RESEND_API_KEY in environment - contact form will be unavailable');
}

if (!ADMIN_EMAIL) {
  console.error('Missing ADMIN_EMAIL in environment - admin notifications will be unavailable');
}

const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;
const app = express();
const FRONTEND_DIR = path.join(__dirname, '../frontend');

// Render terminates TLS at a single edge proxy. Trust exactly one hop so a
// client cannot spoof X-Forwarded-For and bypass the per-IP API rate limit.
app.set('trust proxy', 1);
// Keep Helmet's default CSP directives and only tighten framing: the app is
// never meant to be embedded, and clickjacking protection is enforced both via
// X-Frame-Options and the CSP frame-ancestors directive.
app.use(helmet({
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: {
    directives: {
      'frame-ancestors': ["'none'"],
    },
  },
}));

function isAllowedOrigin(origin) {
  if (!origin) return true; // Non-browser or same-origin request.
  if (allowedOrigins.includes(origin)) return true;
  // Development without an allow list keeps the previous permissive behaviour.
  return !isProduction && allowedOrigins.length === 0;
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

app.use(cors({
  origin(origin, callback) {
    callback(null, isAllowedOrigin(origin));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
}));

app.use('/api/', (req, res, next) => {
  if (isAllowedOrigin(req.headers.origin) || isSameOrigin(req)) {
    return next();
  }
  return res.status(403).json({ error: 'Origin not allowed.' });
});

app.use(express.json({ limit: '10kb' }));

app.get(['/health', '/api/health'], (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Legacy URL for the retired self-guided product. The 301 keeps old links
// working. Must be registered before express.static so the static file never
// wins.
app.get('/self-guided.html', (req, res) => {
  res.redirect(301, '/');
});

// Static asset caching. express.static defaults to `public, max-age=0`, which
// made the browser revalidate styles.css/fonts/images on every single visit
// (verified against production: Cache-Control public, max-age=0). HTML keeps
// the default revalidation so a deploy is picked up immediately; fonts get the
// longest lifetime, other immutable-path assets a day. ETag revalidation still
// applies once a lifetime expires.
function staticCacheControl(filePath) {
  if (/\.(woff2?|otf|ttf)$/i.test(filePath)) {
    return 'public, max-age=604800, must-revalidate';
  }
  if (/\.(css|js|mjs|png|jpe?g|gif|svg|ico|webp|avif|mp4|webm|mp3|xml|txt|json)$/i.test(filePath)) {
    return 'public, max-age=86400, must-revalidate';
  }
  return null;
}

app.use(express.static(FRONTEND_DIR, {
  setHeaders(res, filePath) {
    const cacheControl = staticCacheControl(filePath);
    if (cacheControl) res.setHeader('Cache-Control', cacheControl);
  },
}));

// Music proxy: GitHub release assets are served as application/octet-stream,
// which browsers refuse for <audio>. Stream the asset with the correct MIME
// type and preserve HTTP range requests.
const audioLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many audio requests, please try again later.' },
});

function streamMusic(req, res, url, redirectsLeft = 5) {
  const headers = {};
  if (req.headers.range) headers.Range = req.headers.range;
  if (req.headers['if-range']) headers['If-Range'] = req.headers['if-range'];

  https.get(url, { headers }, (upstream) => {
    if ([301, 302, 303, 307, 308].includes(upstream.statusCode) && upstream.headers.location) {
      upstream.resume();
      if (redirectsLeft <= 0) {
        res.status(502).end();
        return;
      }
      streamMusic(req, res, upstream.headers.location, redirectsLeft - 1);
      return;
    }

    res.status(upstream.statusCode);
    res.set('Content-Type', 'audio/mpeg');
    res.set('Accept-Ranges', upstream.headers['accept-ranges'] || 'bytes');
    if (upstream.headers['content-length']) {
      res.set('Content-Length', upstream.headers['content-length']);
    }
    if (upstream.headers['content-range']) {
      res.set('Content-Range', upstream.headers['content-range']);
    }
    res.set('Cache-Control', 'public, max-age=86400');

    upstream.on('error', (err) => {
      console.error('Music proxy upstream error:', err);
      res.destroy();
    });
    upstream.pipe(res);
  }).on('error', (err) => {
    console.error('Music proxy request error:', err);
    res.status(502).end();
  });
}

app.get('/audio', audioLimiter, (req, res) => {
  streamMusic(req, res, MUSIC_URL);
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api/', apiLimiter);

const FIELD_LIMITS = Object.freeze({
  name: 100,
  email: 254,
  level: 50,
  format: 50,
  delivery: 50,
  message: 2000,
});

const ALLOWED_VALUES = Object.freeze({
  level: new Set(['', 'recreational', 'endurance', 'club', 'racer']),
  format: new Set(['', 'fixed camp', '3 day', '5 day', '7 day', 'flexible']),
  delivery: new Set(['', 'guided', 'bespoke', 'unsure']),
});

// Header-bound fields must not contain CR/LF or other control characters that
// could inject additional email headers. Messages may keep ordinary line breaks.
const HEADER_CONTROL_CHARS = /[\u0000-\u001f\u007f\u2028\u2029]/;
const MESSAGE_CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/;

function validateContact(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid request payload.' };
  }

  const values = {};
  for (const [field, limit] of Object.entries(FIELD_LIMITS)) {
    const raw = body[field];
    if (raw !== undefined && raw !== null && typeof raw !== 'string') {
      return { error: 'Invalid request payload.' };
    }

    const value = (raw || '').trim();
    if (value.length > limit) {
      return { error: 'Input fields exceed maximum allowed length.' };
    }

    const controlChars = field === 'message' ? MESSAGE_CONTROL_CHARS : HEADER_CONTROL_CHARS;
    if (controlChars.test(value)) {
      return { error: 'Input fields contain invalid characters.' };
    }
    values[field] = value;
  }

  if (!values.name || !values.email) {
    return { error: 'Name and email are required.' };
  }

  if (!isValidEmail(values.email)) {
    return { error: 'Invalid email address.' };
  }

  for (const [field, allowed] of Object.entries(ALLOWED_VALUES)) {
    if (!allowed.has(values[field])) {
      return { error: `Invalid ${field} value.` };
    }
  }

  return { values };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function buildClientEmail({ name, email, level, format, delivery, message }) {
  return {
    subject: `Thanks for reaching out to ${SITE_NAME}`,
    html: `
      <div style="font-family: Inter, system-ui, sans-serif; color: #111; line-height: 1.5;">
        <h1 style="margin-bottom: 0.5rem;">Thank you, ${escapeHtml(name)}.</h1>
        <p>We received your request and will be in touch soon with a tailored cycling experience.</p>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Level:</strong> ${escapeHtml(level) || 'Not specified'}</p>
        <p><strong>Block:</strong> ${escapeHtml(format) || 'Not specified'}</p>
        <p><strong>Delivery:</strong> ${escapeHtml(delivery) || 'Not specified'}</p>
        <p><strong>Message:</strong></p>
        <p style="white-space: pre-wrap;">${escapeHtml(message) || 'No message provided.'}</p>
        <p>Expect a reply within 24 hours.</p>
        <p>Ride safe,<br><strong>${SITE_NAME}</strong></p>
      </div>
    `,
  };
}

function buildAdminEmail({ name, email, level, format, delivery, message }) {
  return {
    subject: `New enquiry from ${name}`,
    html: `
      <div style="font-family: Inter, system-ui, sans-serif; color: #111; line-height: 1.5;">
        <h1 style="margin-bottom: 0.5rem;">New ride enquiry</h1>
        <p><strong>Name:</strong> ${escapeHtml(name)}</p>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Level:</strong> ${escapeHtml(level) || 'Not specified'}</p>
        <p><strong>Block:</strong> ${escapeHtml(format) || 'Not specified'}</p>
        <p><strong>Delivery:</strong> ${escapeHtml(delivery) || 'Not specified'}</p>
        <p><strong>Message:</strong></p>
        <p style="white-space: pre-wrap;">${escapeHtml(message) || 'No message provided.'}</p>
      </div>
    `,
  };
}

app.post('/api/contact', async (req, res) => {
  const validation = validateContact(req.body);
  if (validation.error) {
    return res.status(400).json({ error: validation.error });
  }

  const { name, email, level, format, delivery, message } = validation.values;

  if (!resend) {
    return res.status(503).json({ error: 'Email service is not configured. Please contact us directly.' });
  }

  try {
    const clientEmail = buildClientEmail({ name, email, level, format, delivery, message });
    const adminEmail = buildAdminEmail({ name, email, level, format, delivery, message });

    await Promise.all([
      resend.emails.send({
        from: FROM_EMAIL,
        to: email,
        subject: clientEmail.subject,
        html: clientEmail.html,
      }),
      resend.emails.send({
        from: FROM_EMAIL,
        to: ADMIN_EMAIL,
        subject: adminEmail.subject,
        html: adminEmail.html,
      }),
    ]);

    return res.json({ success: true, message: 'Email sent successfully.' });
  } catch (error) {
    console.error('Resend email error:', error);
    return res.status(500).json({ error: 'Unable to send confirmation email. Please try again later.' });
  }
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found.' });
  }

  res.status(404).send('Not found');
});

// Final error handler: log details server-side, but never expose stack traces
// or internal error messages to clients.
app.use((err, req, res, next) => {
  console.error('Unhandled request error:', err);
  if (res.headersSent) {
    return next(err);
  }

  const statusCode = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
    ? err.status
    : 500;
  const message = statusCode === 400
    ? 'Invalid request payload.'
    : statusCode === 413
      ? 'Request payload too large.'
      : 'Internal server error.';

  return res.status(statusCode).json({ error: message });
});

const PORT_NUMBER = Number(PORT) || 10000;

app.listen(PORT_NUMBER, () => {
  console.log(`Back-end service listening on http://localhost:${PORT_NUMBER}`);
});
