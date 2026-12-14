import { defineConfig } from 'prisma/config';

// Client generation does not require access to a database or migration credentials.
export default defineConfig({ schema: 'prisma/schema.prisma' });
