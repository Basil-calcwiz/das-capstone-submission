import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { AuthService } from './services/authService.js';
import { CheckinService } from './services/checkinService.js';
import { WaitlistService } from './services/waitlistService.js';
import { runMaintenanceJob } from './jobs/maintenance.js';
import { seedDemoData } from './db/seedDemo.js';
import { systemClock } from './lib/clock.js';
import { assertTicketSecretConfigured } from './lib/ticketToken.js';
import { DATABASE_PATH, PORT, TICKET_SECRET, isDemoMode } from './config.js';

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository or payment gateway. With no repository, it
// uses an empty SQLite database in memory.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  allowPaidCancellation = false,
  clock = systemClock,
  ticketSecret = TICKET_SECRET,
} = {}) {
  const now = () => clock.now();
  const authService = new AuthService(repository);
  const waitlistService = new WaitlistService({ repository, now });
  const checkinService = new CheckinService({ repository, now, secret: ticketSecret });
  const eventService = createEventService({ repository, now });
  const bookingService = createBookingService({
    repository,
    paymentGateway,
    waitlistService,
    allowPaidCancellation,
    now,
  });
  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    authService,
    waitlistService,
    checkinService,
  });
  const server = createAppServer({ router });
  server.services = { authService, waitlistService, checkinService, eventService, bookingService };
  return server;
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export async function startServer(port = PORT, databasePath = DATABASE_PATH) {
  // Fail fast in NODE_ENV=production if TICKET_SECRET is missing.
  assertTicketSecretConfigured();

  const repository = createSqliteRepository({ path: databasePath });
  if (isDemoMode()) {
    await seedDemoData(repository, { quiet: true });
  }

  const server = createTicketingServer({ repository, allowPaidCancellation: true });

  // Build 8 scheduled maintenance job: expire unpaid holds and roll over waitlist offers every 30s.
  const maintenanceTimer = setInterval(() => {
    runMaintenanceJob({
      repository,
      waitlistService: server.services.waitlistService,
    }).catch((err) => {
      console.error('Maintenance job error:', err.message);
    });
  }, 30 * 1000);
  maintenanceTimer.unref();

  server.on('close', () => {
    clearInterval(maintenanceTimer);
    repository.close();
  });

  server.listen(port, () => {
    console.log(`PulseTix Event Ticketing server listening on http://localhost:${port}`);
    console.log(`Data is stored in ${databasePath}`);
    if (isDemoMode()) {
      console.log('Demo Mode enabled (local dev): 5 virtual accounts ready on /login');
    }
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
