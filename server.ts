import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Load Firebase projectId from firebase-applet-config.json (public web config)
let configProjectId = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { projectId?: string };
    configProjectId = raw.projectId || '';
  }
} catch {
  // Ignore config read error; env var can supply FIREBASE_PROJECT_ID
}

const ENV_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || '').trim();
const FIREBASE_PROJECT_ID = configProjectId || ENV_PROJECT_ID;

// Google Secure Token JWKS endpoint for verifying Firebase ID tokens (no IAM required)
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

interface AuthenticatedRequest extends Request {
  firebaseUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
}

async function requireFirebaseUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'Token autentikasi diperlukan.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token || !FIREBASE_PROJECT_ID) {
    res.status(401).json({ ok: false, error: 'Konfigurasi autentikasi server belum lengkap.' });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
      clockTolerance: 60,
    });

    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    const emailVerified = payload.email_verified === true;
    const uid = typeof payload.sub === 'string' ? payload.sub : '';

    if (!uid || !email || !emailVerified) {
      res.status(403).json({ ok: false, error: 'Akun Google harus terverifikasi.' });
      return;
    }

    req.firebaseUser = { uid, email, emailVerified };
    next();
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    const msg =
      code === 'ERR_JWT_EXPIRED'
        ? 'Sesi login kedaluwarsa. Muat ulang halaman atau masuk kembali.'
        : code === 'ERR_JWT_CLAIM_VALIDATION_FAILED'
          ? 'Konfigurasi proyek Firebase server tidak cocok dengan token login.'
          : 'Sesi tidak valid atau server gagal memverifikasi token.';
    res.status(401).json({ ok: false, error: msg });
  }
}

function isSafeHttpsUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^0\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function normalizePhoneIndonesia(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

function cleanSecretValue(raw: string | undefined): string {
  return (raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

function formatMetaErrorMessage(status: number, rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { code?: number; message?: string; error_subcode?: number };
    };
    const code = parsed.error?.code;
    if (code === 190) {
      return 'Token Meta (WA_API_TOKEN) kedaluwarsa atau tidak valid (Error 190). Buat token baru di Meta (disarankan System User Token permanen) lalu perbarui di Secrets.';
    }
    if (code === 131030) {
      return 'Nomor WhatsApp tujuan belum terdaftar di daftar nomor uji coba Meta (Error 131030). Tambahkan nomor orang tua di WhatsApp → API Setup.';
    }
    if (code === 131047) {
      return 'Di luar jendela pesan 24 jam Meta (Error 131047). Diperlukan Message Template resmi Meta yang sudah disetujui.';
    }
    if (code === 100) {
      return 'Parameter Meta tidak valid (Error 100). Pastikan WA_PHONE_NUMBER_ID adalah Phone Number ID (bukan ID Akun WABA).';
    }
    if (parsed.error?.message) {
      return `HTTP ${status} (Meta #${code ?? '-'}): ${parsed.error.message.slice(0, 140)}`;
    }
  } catch {
    // Fallback to raw body below
  }
  return `HTTP ${status}: ${rawBody.slice(0, 180) || 'Gagal menghubungi gateway WhatsApp.'}`;
}

function getWhatsAppConfigStatus() {
  const provider = cleanSecretValue(process.env.WA_PROVIDER).toLowerCase();
  const apiUrl = cleanSecretValue(process.env.WA_API_URL);
  const apiToken = cleanSecretValue(process.env.WA_API_TOKEN);
  const phoneNumberId = cleanSecretValue(process.env.WA_PHONE_NUMBER_ID);

  const hasToken = apiToken.length > 0;
  const hasPhoneNumberId = phoneNumberId.length > 0;
  const hasValidApiUrl = isSafeHttpsUrl(apiUrl);

  let configured = false;
  let note = 'Kredensial WhatsApp Gateway belum dikonfigurasi pada environment server.';

  if (provider === 'meta_cloud') {
    configured = hasToken && hasPhoneNumberId;
    note = configured
      ? 'Meta WhatsApp Cloud API siap mengirim pesan.'
      : 'Lengkapi WA_API_TOKEN dan WA_PHONE_NUMBER_ID di server Secrets.';
  } else if (provider === 'fonnte' || provider === 'wablas' || provider === 'webhook') {
    configured = hasToken && hasValidApiUrl;
    note = configured
      ? `Gateway ${provider.toUpperCase()} siap mengirim pesan melalui HTTPS.`
      : 'Lengkapi WA_API_URL (HTTPS publik) dan WA_API_TOKEN di server Secrets.';
  }

  return {
    provider: provider || 'belum_diatur',
    configured,
    hasToken,
    hasPhoneNumberId,
    hasValidApiUrl,
    note,
  };
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'sapa-maja' });
  });

  app.get('/api/whatsapp/status', requireFirebaseUser, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ ok: true, ...getWhatsAppConfigStatus() });
  });

  app.post('/api/whatsapp/send', requireFirebaseUser, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as {
      phone?: unknown;
      message?: unknown;
      mode?: unknown;
    };

    const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
    const requestedMode = typeof body.mode === 'string' ? body.mode : 'simulasi';

    if (!rawMessage || rawMessage.length > 1000) {
      res.status(400).json({ ok: false, error: 'Pesan tidak valid (maksimal 1000 karakter).' });
      return;
    }

    const oneWayFooter =
      '\n\n_Pesan ini dikirim otomatis satu arah oleh sistem SAPA MAJA. Mohon tidak membalas ke nomor ini._';
    const hasOneWayNote = /tidak membalas|satu arah|no-?reply/i.test(rawMessage);
    const message =
      !hasOneWayNote && rawMessage.length + oneWayFooter.length <= 1000
        ? `${rawMessage}${oneWayFooter}`
        : rawMessage;

    const normalizedPhone = normalizePhoneIndonesia(rawPhone);
    if (normalizedPhone.length < 9 || normalizedPhone.length > 16) {
      res.status(400).json({ ok: false, error: 'Nomor WhatsApp orang tua tidak valid.' });
      return;
    }

    const statusInfo = getWhatsAppConfigStatus();

    // If explicitly in simulation mode or server gateway is not configured, stay honest
    if (requestedMode === 'simulasi' || !statusInfo.configured) {
      res.json({
        ok: true,
        deliveryStatus: 'simulasi',
        provider: statusInfo.provider,
        message: statusInfo.configured
          ? 'Pesan dicatat dalam mode simulasi (tidak dikirim ke perangkat).'
          : 'Gateway WhatsApp server belum dikonfigurasi. Pesan dicatat sebagai simulasi.',
      });
      return;
    }

    const provider = statusInfo.provider;
    const apiToken = cleanSecretValue(process.env.WA_API_TOKEN);
    const apiUrl = cleanSecretValue(process.env.WA_API_URL);
    const phoneNumberId = cleanSecretValue(process.env.WA_PHONE_NUMBER_ID);

    try {
      let response: globalThis.Response;

      if (provider === 'meta_cloud') {
        const endpoint = `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`;
        response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: normalizedPhone,
            type: 'text',
            text: { body: message },
          }),
        });
      } else if (provider === 'fonnte') {
        response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            Authorization: apiToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            target: normalizedPhone,
            message,
          }),
        });
      } else if (provider === 'wablas') {
        response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            Authorization: apiToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            phone: normalizedPhone,
            message,
          }),
        });
      } else {
        // Generic HTTPS Webhook
        response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            to: normalizedPhone,
            message,
            source: 'sapa-maja',
          }),
        });
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        const friendlyError =
          provider === 'meta_cloud'
            ? formatMetaErrorMessage(response.status, errText)
            : `HTTP ${response.status}: ${errText.slice(0, 180) || 'Gagal menghubungi gateway WhatsApp.'}`;
        res.status(502).json({
          ok: false,
          deliveryStatus: 'gagal',
          provider,
          errorMessage: friendlyError,
        });
        return;
      }

      res.json({
        ok: true,
        deliveryStatus: 'terkirim',
        provider,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kesalahan jaringan ke gateway WhatsApp.';
      res.status(502).json({
        ok: false,
        deliveryStatus: 'gagal',
        provider,
        errorMessage: msg.slice(0, 200),
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SAPA MAJA server running on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
