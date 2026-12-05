process.env.DATABASE_URL ??=
  'postgresql://placeholder:placeholder@127.0.0.1:5432/m2u_topup';

const { prisma } = await import('../src/infrastructure/database/prisma.js');
console.log('Prisma PostgreSQL adapter and generated client import passed.');
await prisma.$disconnect();
