import dotenv from 'dotenv';
import { resolve } from 'node:path';
import app from './index.js';

dotenv.config({ path: resolve(import.meta.dirname, '../../.env') });

export default app;

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 4000);
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`M2U Top-Up API listening on http://127.0.0.1:${port}`);
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.maxRequestsPerSocket = 1_000;
}
