import cors from 'cors';
import express from 'express';
import { assertEmailOtpConfiguration } from './email-otp.js';

export function createApp(businessRouter) {
  const app = express();
  const production = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  if (production) {
    assertEmailOtpConfiguration();
    if (process.env.FRONTEND_ORIGIN) {
      let origin;
      try { origin = new URL(process.env.FRONTEND_ORIGIN); } catch { throw new Error('FRONTEND_ORIGIN must be a valid HTTPS origin'); }
      if (origin.protocol !== 'https:' || origin.origin !== process.env.FRONTEND_ORIGIN)
        throw new Error('FRONTEND_ORIGIN must be a valid HTTPS origin');
    }
  }
  const corsOrigin = process.env.FRONTEND_ORIGIN ?? (production ? null : 'http://localhost:5173');
  if (corsOrigin) app.use(cors({ origin: corsOrigin }));
  if (process.env.VERCEL) app.set('trust proxy', 1);
  app.disable("x-powered-by");
  app.use((req,res,next)=>{res.set({"X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; base-uri 'none'; frame-ancestors 'none'","Cache-Control":"no-store, private","CDN-Cache-Control":"no-store","Vercel-CDN-Cache-Control":"no-store","Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(), microphone=(), geolocation=()"});if(production)res.set('Strict-Transport-Security','max-age=31536000; includeSubDomains');next();});
  const standardJson = express.json({ limit: '64kb' });
  app.use((req, res, next) => {
    // The logo upload has a separate parser after authorization.
    if (req.method === 'PATCH' && /^\/api\/v1\/system-settings\/?$/i.test(req.path)) return next();
    return standardJson(req, res, next);
  });

  app.get('/api/v1/health', (_request, response) => {
    response.json({ status: 'ok', service: 'm2u-topup-api' });
  });

  app.set("json replacer", (_key, value) => typeof value === "bigint" ? value.toString() : value);
  if (businessRouter) app.use("/api/v1", businessRouter);
  app.use((error, _req, res, next) => {
    void next;
    const databaseUnavailable =
      error.code === 'P1001' ||
      error.code === 'ECONNREFUSED' ||
      error.code === '57P03' ||
      error.code === '08001';
    const status = error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' ? 400 : databaseUnavailable
      ? 503
      : error.status ||
        (error.code === 'P2002' || error.code === 'P2034'
          ? 409
          : error.code === 'P2003'
            ? 400
            : 500);
    const safeErrors = {
      400: error.type === 'entity.parse.failed' ? 'Invalid JSON body' : 'Invalid request',
      401: 'Authentication required', 403: 'Forbidden', 404: 'Not found',
      409: error.code === 'P2002' ? 'A record with this unique value already exists' : error.code === 'P2034' ? 'A concurrent update changed this record. Refresh and retry.' : 'This operation conflicts with the current record state',
      413: 'Request is too large', 422: 'Invalid request data', 429: 'Too many requests',
      500: 'Internal server error', 503: 'Service temporarily unavailable',
    };
    const internalDetail = /(?:prisma|\bselect\b|\binsert\b|\bupdate\b|\bdelete\b|\bcreate table\b|sqlstate|stack(?:trace)?|node_modules|\.js:\d+|password|credential|bearer|token|otp|authorization|database_url)/i;
    const safeClientMessage = status >= 400 && status < 500 && typeof error.message === 'string' && error.message.length <= 240 && !internalDetail.test(error.message);
    const message = databaseUnavailable ? 'Database unavailable' : error.code === 'P2002' ? 'A record with this unique value already exists' : error.code === 'P2003' ? 'A related record does not exist or is still in use' : safeClientMessage ? error.message : safeErrors[status] ?? 'Internal server error';
    res.status(status).json({ error: message, code: databaseUnavailable ? 'DATABASE_UNAVAILABLE' : error.code === 'P2002' ? 'DUPLICATE_RECORD' : undefined });
  });
  return app;
}
