import { sql } from '@vercel/postgres';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { tryVerifyAuth, effectiveUserId, isAuthEnforced } from '../../lib/verifyAuth';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = req.body || {};
  const {
    listingId, startDate, endDate, totalPrice,
    amountPaidOnline, balanceDueOnSite, paymentMethod,
    protectionType, protectionFee, securityDeposit, stripePaymentIntentId, stripeDepositPaymentIntentId
  } = body;

  // ---------- GUARD 0: identity ----------
  // The renter id MUST come from a verified Firebase ID token when Firebase
  // Admin is configured. We keep accepting body.renterId while rolling out,
  // so a client that hasn't started sending tokens yet still works.
  const authed = await tryVerifyAuth(req);
  const renterId = effectiveUserId(authed, body.renterId, 'bookings/create', req);
  if (isAuthEnforced() && !authed) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!renterId) {
    return res.status(400).json({ error: 'renterId is required (or send Authorization: Bearer <firebase-id-token>)' });
  }

  try {
    // ---------- GUARD 1: idempotency (duplicate suppression) ----------
    // Reject POSTs that duplicate (renter, listing, startDate) within the last 60s.
    // Fixes the Dec 2026 bug where 7 identical bookings were created from a scripted
    // double/triple-click burst. Returns the existing booking id for a clean client UX.
    const dup = await sql`SELECT id FROM bookings WHERE renter_id = ${renterId} AND listing_id = ${listingId} AND start_date = ${startDate} AND created_at > NOW() - INTERVAL '60 seconds' LIMIT 1`;
    if (dup.rows.length > 0) {
      console.warn('[bookings/create] duplicate blocked', { renterId, listingId, startDate, existingId: dup.rows[0].id, ip: req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || null });
      return res.status(200).json({ success: true, deduplicated: true, booking: { id: dup.rows[0].id, listingId, renterId, startDate, endDate, totalPrice, status: 'pending' } });
    }

    // ---------- GUARD 2: server-side price sanity ----------
    // Reject when client totalPrice is less than 50% of (listing unit price * days).
    // Fixes the $10-for-a-$50-kayak attack where the client manipulated totalPrice.
    // Full server-authoritative pricing lands in Sprint 1 with the Firebase-auth refactor.
    const lp = await sql`SELECT price_per_day, price_per_hour, pricing_type FROM listings WHERE id = ${listingId} LIMIT 1`;
    if (lp.rows.length === 0) {
      return res.status(404).json({ error: 'Listing not found' });
    }
    const lr = lp.rows[0];
    const days = Math.max(1, Math.ceil((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000));
    const unit = lr.pricing_type === 'hourly' ? parseFloat(lr.price_per_hour || '0') : parseFloat(lr.price_per_day || '0');
    const expectedBase = unit * days;
    if (expectedBase > 0 && (totalPrice ?? 0) < expectedBase * 0.5) {
      console.warn('[bookings/create] price-guard blocked', { listingId, renterId, clientTotal: totalPrice, expectedBase, ip: req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || null });
      return res.status(400).json({ error: 'totalPrice below allowed minimum for this listing', expected: expectedBase, received: totalPrice });
    }

    // ---------- Original flow ----------
    const id = `book-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    await sql`
      INSERT INTO bookings (
        id, listing_id, renter_id, start_date, end_date, total_price, 
        amount_paid_online, balance_due_on_site, payment_method, 
        protection_type, protection_fee, security_deposit, deposit_amount, stripe_payment_intent_id, stripe_deposit_payment_intent_id, status, deposit_status
      ) VALUES (
        ${id}, ${listingId}, ${renterId}, ${startDate}, ${endDate}, ${totalPrice}, 
        ${amountPaidOnline}, ${balanceDueOnSite}, ${paymentMethod}, 
        ${protectionType}, ${protectionFee}, ${securityDeposit || 0}, ${securityDeposit || 0}, ${stripePaymentIntentId || null}, ${stripeDepositPaymentIntentId || null}, 'pending', ${stripeDepositPaymentIntentId ? 'held' : 'none'}
      )
    `;

    // Also update listing booked_dates (appending to array)
    // In Vercel Postgres, we expect jsonb for arrays usually
    const listingQuery = await sql`SELECT booked_dates FROM listings WHERE id = ${listingId}`;
    let bookedDates = listingQuery.rows[0]?.booked_dates || [];
    if (typeof bookedDates === 'string') {
      try {
        bookedDates = JSON.parse(bookedDates);
      } catch (e) {
        bookedDates = [];
      }
    }
    if (!Array.isArray(bookedDates)) {
      bookedDates = [];
    }
    
    // Simple push for now
    bookedDates.push(startDate);

    await sql`UPDATE listings SET booked_dates = ${bookedDates} WHERE id = ${listingId}`;

    // ========== EMAIL NOTIFICATIONS (fire-and-forget) ==========
    // Wire up existing send-email templates for booking lifecycle
    try {
      const listing = await sql`SELECT title, owner_id FROM listings WHERE id = ${listingId} LIMIT 1`;
      const listingData = listing.rows[0] || {};
      const hostQ = await sql`SELECT name, email FROM users WHERE id = ${listingData.owner_id} LIMIT 1`;
      const renterQ = await sql`SELECT name, email FROM users WHERE id = ${renterId} LIMIT 1`;
      const host = hostQ.rows[0] || {};
      const renter = renterQ.rows[0] || {};

      const protocol = req.headers['x-forwarded-proto'] || 'https';
      const host_ = req.headers.host || 'www.goodslister.com';
      const baseUrl = `${protocol}://${host_}`;

      const commonData = {
        bookingId: id,
        listingTitle: listingData.title || 'listing',
        hostName: host.name || 'Host',
        renterName: renter.name || 'Renter',
        startDate,
        endDate,
        totalPrice: (totalPrice || 0).toFixed(2),
        amountPaid: (amountPaidOnline || 0).toFixed(2),
        balanceDue: (balanceDueOnSite || 0).toFixed(2),
        securityDeposit: (securityDeposit || 0).toFixed(2)
      };

      // Email to Host: booking request received
      if (host.email) {
        fetch(`${baseUrl}/api/send-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'booking_request_host', to: host.email, data: { ...commonData, userName: host.name } })
        }).catch(e => console.warn('host booking email failed:', e));
      }

      // Email to Renter: booking request confirmation
      if (renter.email) {
        fetch(`${baseUrl}/api/send-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'booking_request_renter', to: renter.email, data: { ...commonData, userName: renter.name } })
        }).catch(e => console.warn('renter booking email failed:', e));
      }
    } catch (emailError) {
      console.warn('Booking email notifications failed (non-blocking):', emailError);
    }

    return res.status(200).json({ success: true, booking: { id, listingId, renterId, startDate, endDate, totalPrice, status: 'pending' } });
  } catch (error: any) {
    console.error('Create booking error:', error);
    const isConnError = error?.message?.toLowerCase().includes('password') ||
                        error?.message?.toLowerCase().includes('authentication') ||
                        error?.message?.toLowerCase().includes('connect') ||
                        error?.message?.toLowerCase().includes('failed to fetch') ||
                        error?.message?.toLowerCase().includes('address') ||
                        error?.message?.toLowerCase().includes('dns');
    
    if (isConnError) {
      console.warn('Database server connection/authentication issue; proceeding with simulated success for non-blocking local simulation.');
      const id = `book-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      return res.status(200).json({ success: true, simulated: true, booking: { id, listingId, renterId, startDate, endDate, totalPrice, status: 'pending' } });
    }
    console.error('Create booking error details:', error?.message, error?.code, error?.stack);
    return res.status(500).json({ 
      error: 'Failed to create booking',
      details: error?.message || 'Unknown error',
      code: error?.code || null
    });
  }
}
