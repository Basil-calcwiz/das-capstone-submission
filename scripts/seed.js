// Run with: npm run seed
// Idempotently fills the server's SQLite database with demo users, Nigerian events,
// staff assignments, and sample bookings so every role works immediately.

import { DATABASE_PATH } from '../src/config.js';
import { seedDemoData, DEMO_USERS, DEMO_PASSWORD } from '../src/db/seedDemo.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const repository = createSqliteRepository({ path: DATABASE_PATH });
try {
  const { usersCreated, eventsCreated } = await seedDemoData(repository);
  console.log(`Seed complete in ${DATABASE_PATH} (${usersCreated} user(s) updated/created, ${eventsCreated} event(s) created).`);
  console.log('\nDemo accounts (Password for all: ' + DEMO_PASSWORD + '):');
  for (const u of DEMO_USERS) {
    console.log(`  [${u.role.padEnd(9)}] ${u.email.padEnd(25)} (${u.name})`);
  }
} finally {
  repository.close();
}
