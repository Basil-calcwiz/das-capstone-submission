/**
 * Background maintenance job (Build 8):
 * - Cancels unpaid pending bookings older than hold time (e.g. 10 minutes)
 * - Releases seats atomically
 * - Offers newly freed seats to the next person waiting on the waitlist
 * - Expires unaccepted waitlist offers
 */
export async function runMaintenanceJob({
  repository,
  waitlistService,
  holdTimeSeconds = 10 * 60,
  now = () => new Date(),
}) {
  const currentTime = typeof now === 'function' ? now() : now;
  const cutoffIso = new Date(currentTime.getTime() - holdTimeSeconds * 1000).toISOString();

  let cancelledBookingsCount = 0;
  const expiredBookings = await repository.listExpiredPendingBookings(cutoffIso);

  for (const booking of expiredBookings) {
    const transitioned = await repository.transitionBookingStatus(
      booking.reference,
      'pending',
      'cancelled',
      { cancelledAt: currentTime.toISOString() },
    );

    if (transitioned) {
      cancelledBookingsCount += 1;
      await repository.releaseSeats(booking.tierId, booking.quantity);
      if (waitlistService) {
        await waitlistService.offerNextSeats(booking.tierId);
      }
    }
  }

  let expiredOffersCount = 0;
  if (waitlistService) {
    expiredOffersCount = await waitlistService.expireOffers();
  }

  return {
    cancelledBookingsCount,
    expiredOffersCount,
  };
}
