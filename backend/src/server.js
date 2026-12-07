import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { createApp } from './app.js';

dotenv.config({ path: resolve(import.meta.dirname, '../../.env') });

const { businessRouter } = await import("./business.js");
const app = createApp(businessRouter());

export default app;

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 4000);
  app.listen(port, '127.0.0.1', () => {
    console.log(`M2U Top-Up API listening on http://127.0.0.1:${port}`);
  });
}
