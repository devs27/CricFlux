import 'dotenv/config';
import { prisma } from '../src/index';
import { seedAdmin, seedReferenceData } from '../src/seed';

async function main() {
  await seedReferenceData();
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (email && password) await seedAdmin(email, password);
  else console.warn('ADMIN_EMAIL / ADMIN_PASSWORD not set: admin user not seeded');
  console.log('Seed complete');
}
main().finally(() => prisma.$disconnect());
