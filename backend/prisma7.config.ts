import dotenv from 'dotenv';
import { defineConfig } from 'prisma/config';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const configDirectory = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(configDirectory, '../.env') });

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_URL_UNPOOLED;
if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
  if (!runtimeUrl || !migrationUrl)
    throw new Error('Production migrations require separate runtime and migration database URLs.');
  const runtime = new URL(runtimeUrl);
  const migration = new URL(migrationUrl);
  if (runtime.username === migration.username || runtime.pathname !== migration.pathname)
    throw new Error('Production migration role must differ from the runtime role and target the same database.');
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: migrationUrl ?? runtimeUrl ?? '' },
});
