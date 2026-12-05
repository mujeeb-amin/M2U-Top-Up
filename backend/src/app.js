import cors from 'cors';
import express from 'express';

export function createApp(businessRouter) {
  const app = express();
  if (process.env.NODE_ENV === 'production') {
    let origin;
    try { origin = new URL(process.env.FRONTEND_ORIGIN ?? ''); } catch { throw new Error('Production FRONTEND_ORIGIN must be a valid HTTPS origin'); }
    if (origin.protocol !== 'https:' || !/^[a-f0-9]{64}$/i.test(process.env.TOTP_ENCRYPTION_KEY ?? '')) throw new Error('Production requires HTTPS FRONTEND_ORIGIN and a 32-byte TOTP_ENCRYPTION_KEY');
  }
  app.use(
    cors({ origin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173' }),
  );
  app.disable("x-powered-by");
  app.use((req,res,next)=>{res.set({"X-Content-Type-Options":"nosniff","Cache-Control":"no-store","Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(), microphone=(), geolocation=()"});if(process.env.NODE_ENV==='production'&&req.secure)res.set('Strict-Transport-Security','max-age=31536000; includeSubDomains');next();});
  app.use(express.json({limit:"64kb"}));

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
