import cors from 'cors';
import express from 'express';

export function createApp(businessRouter) {
  const app = express();
  const production = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  if (production) {
    if (!/^[a-f0-9]{64}$/i.test(process.env.TOTP_ENCRYPTION_KEY ?? ''))
      throw new Error('Production requires a 32-byte TOTP_ENCRYPTION_KEY');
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
  app.use((req,res,next)=>{res.set({"X-Content-Type-Options":"nosniff","Cache-Control":"no-store, private","CDN-Cache-Control":"no-store","Vercel-CDN-Cache-Control":"no-store","Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(), microphone=(), geolocation=()"});if(production)res.set('Strict-Transport-Security','max-age=31536000; includeSubDomains');next();});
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
    const status = databaseUnavailable
      ? 503
      : error.status ||
        (error.code === 'P2002' || error.code === 'P2034'
          ? 409
          : error.code === 'P2003'
            ? 400
            : 500);
    const message = databaseUnavailable
      ? 'Database unavailable. Start PostgreSQL and check DATABASE_URL.'
      : status === 500
        ? 'Internal server error'
        : error.code === 'P2002'
          ? 'A record with this unique value already exists'
          : error.code === 'P2034'
            ? 'A concurrent update changed this record. Refresh and retry.'
            : error.code === 'P2003'
              ? 'A related record does not exist or is still in use'
              : error.message;
    res.status(status).json({ error: message });
  });
  return app;
}
