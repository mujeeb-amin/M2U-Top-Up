import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { createApp } from './create-app.js';

dotenv.config({ path: resolve(import.meta.dirname, '../../.env') });

const { businessRouter } = await import('./business.js');
const app = createApp(businessRouter());

export default app;
