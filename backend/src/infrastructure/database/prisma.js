import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { resolve } from 'node:path';
import { PrismaClient } from '../../../generated/prisma/client.ts';

dotenv.config({ path: resolve(import.meta.dirname, '../../../../.env') });

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL must be configured before using Prisma.');
}

export const pool = new pg.Pool({
  connectionString,
  max: Number(process.env.DATABASE_POOL_MAX ?? (process.env.VERCEL ? 2 : 10)),
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
});
const adapter = new PrismaPg(pool);

export const prisma = new PrismaClient({ adapter });
