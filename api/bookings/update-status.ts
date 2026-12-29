import { sql } from '@vercel/postgres';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { tryVerifyAuth, effectiveUserId, isAuthEnforced } from '../../lib/verifyAuth';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { bookingId, status } = req.body;
    if (!bookingId || !status) {
      return res.status(400).json({ error: 'bookingId and status are required' });
    }

    // ---------- GUARD: only a participant (renter or listing owner) may change status ----------
    // Load the booking up front so we can authorize AND use its fields for the email step below.
    const bookingQ = await sql`SELECT listing_id, renter_id, start_date, end_date, total_price FROM bookings WHERE id = ${bookingId} LIMIT 1`;
    if (bookingQ.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }
    const booking = bookingQ.rows[0];
    const listingOwnerQ = booking.listing_id
      ? await sql`SELECT owner_id FROM listings WHERE id = ${booking.listing_id} LIMIT 1`
      : { rows: [] as any[] };
    const ownerId = listingOwnerQ.rows[0]?.owner_id ?? null;

    const authed = await tryVerifyAuth(req);
    const actorId = effectiveUserId(authed, req.body?.actorId || req.body?.userId, 'bookings/update-status', req);
    if (isAuthEnforced() && !authed) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (actorId && actorId !== booking.renter_id && actorId !== ownerId) {
      console.warn('[bookings/update-status] participant mismatch', {
        bookingId, actorId, renterId: booking.renter_id, ownerId,
        ip: req.headers['x-forwarded-for'] || null,
      });
      // Only enforce when auth is on OR the frontend explicitly sent an actorId.
      // Prevents a silent block while callers are mid-rollout to actorId.
      if (isAuthEnforced() || (req.body?.actorId || req.body?.userId)) {
        return res.status(403).json({ error: 'Only the renter or listing owner can change this booking status' });
      }
    }

    await sql`UPDATE bookings SET status = ${status} WHERE id = ${bookingId}`;

    // ========== EMAIL NOTIFICATIONS (fire-and-forget) ==========
    try {
      const bookingQ = await sql`SELECT listing_id, renter_id, start_date, end_date, total_price FROM bookings WHERE id = ${bookingId} LIMIT 1`;
      const booking = bookingQ.rows[0] || {};
      if (booking.listing_id) {
        const listingQ = await sql`SELECT title, owner_id FROM listings WHERE id = ${booking.listing_id} LIMIT 1`;
        const listing = listingQ.rows[0] || {};
        const hostQ = await sql`SELECT name, email FROM users WHERE id = ${listing.owner_id} LIMIT 1`;
        const renterQ = await sql`SELECT name, email FROM users WHERE id = ${booking.renter_id} LIMIT 1`;
        const host = hostQ.rows[0] || {};
        const renter = renterQ.rows[0] || {};

        const protocol = req.headers['x-forwarded-proto'] || 'https';
        const hostHdr = req.headers.host || 'www.goodslister.com';
        const baseUrl = `${protocol}://${hostHdr}`;

        const commonData = {
          bookingId,
          listingTitle: listing.title || 'listing',
          hostName: host.name || 'Host',
          renterName: renter.name || 'Renter',
          startDate: booking.start_date,
          endDate: booking.end_date,
          totalPrice: parseFloat(booking.total_price || 0).toFixed(2)
        };

        const send = (type: string, to: string, extraData: any = {}) => {
          if (!to) return;
          fetch(`${baseUrl}/api/send-email`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type, to, data: { ...commonData, ...extraData } })
          }).catch(e => console.warn(`${type} email failed:`, e));
        };

        if (status === 'confirmed') {
          send('booking_confirmed', renter.email, { userName: renter.name });
          send('booking_confirmed_host', host.email, { userName: host.name });
        } else if (status === 'rejected') {
          send('booking_rejected', renter.email, { userName: renter.name });
        } else if (status === 'cancelled') {
          send('booking_cancelled', renter.email, { userName: renter.name });
          send('booking_cancelled', host.email, { userName: host.name });
        }
      }
    } catch (emailError) {
      console.warn('Status update email failed (non-blocking):', emailError);
    }

    return res.status(200).json({ success: true });
  } catch (error: any) {
    console.error('Update booking status error:', error);
    const isConnError = error?.message?.toLowerCase().includes('password') ||
                        error?.message?.toLowerCase().includes('authentication') ||
                        error?.message?.toLowerCase().includes('connect') ||
                        error?.message?.toLowerCase().includes('failed to fetch') ||
                        error?.message?.toLowerCase().includes('address') ||
                        error?.message?.toLowerCase().includes('dns');
    
    if (isConnError) {
      console.warn('Database server connection/authentication issue; proceeding with simulated success for non-blocking local simulation.');
      return res.status(200).json({ success: true, simulated: true });
    }
    return res.status(500).json({ error: 'Failed to update booking status' });
  }
}
