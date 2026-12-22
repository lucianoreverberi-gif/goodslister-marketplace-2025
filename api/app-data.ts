import { sql } from '@vercel/postgres';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 's-maxage=1, stale-while-revalidate');

  const defaultCategoryImages: Record<string, string> = {
    "Motorcycles": 'https://images.unsplash.com/photo-1625043484555-5654b594199c?q=80&w=1974&auto=format&fit=crop',
    "Bikes": 'https://images.unsplash.com/photo-1511994298241-608e28f14fde?q=80&w=2070&auto=format&fit=crop',
    "Boats": 'https://images.unsplash.com/photo-1593853992454-0371391a03a8?q=80&w=2070&auto=format&fit=crop',
    "Camping": 'https://images.unsplash.com/photo-1537565266759-34f2b345716d?q=80&w=1974&auto=format&fit=crop',
    "Winter Sports": 'https://images.unsplash.com/photo-1551690628-99de0e94411e?q=80&w=1974&auto=format&fit=crop',
    "Water Sports": 'https://images.unsplash.com/photo-1570533158623-3a5101657c98?q=80&w=2070&auto=format&fit=crop',
    "RVs": 'https://images.unsplash.com/photo-1558223533-4c5c7f186358?q=80&w=2070&auto=format&fit=crop',
    "ATVs & UTVs": 'https://images.unsplash.com/photo-1634567292109-768a4b37f2c9?q=80&w=1974&auto=format&fit=crop',
  };

  try {
    if (process.env.POSTGRES_URL) {
      try {
        await sql`UPDATE users SET email = 'carlos.demo@goodslister.com' WHERE id = 'user-1' AND email = 'carlos.gomez@example.com'`;
        await sql`UPDATE users SET email = 'ana.demo@goodslister.com' WHERE id = 'user-2' AND email = 'ana.rodriguez@example.com'`;
      } catch (dbErr) {
        console.warn("User email database migration skipped/failed:", dbErr);
      }
    }
    const logoQuery = await sql`SELECT value FROM site_config WHERE key = 'logo_url'`;
    const slidesQuery = await sql`SELECT * FROM hero_slides`;
    const bannersQuery = await sql`SELECT * FROM banners`;
    const categoryImagesQuery = await sql`SELECT value FROM site_config WHERE key = 'category_images'`;
    const usersQuery = await sql`SELECT * FROM users`;
    const listingsQuery = await sql`SELECT * FROM listings`;
    const bookingsQuery = await sql`SELECT * FROM bookings`;

    const users = usersQuery.rows.map(row => ({
      id: row.id,
      name: row.name,
      // email intentionally stripped from public dump to prevent address-harvesting.
      // Authenticated endpoints (TODO Sprint 1: /api/user/me) should return self-email.
      email: undefined,
      registeredDate: row.registered_date ? new Date(row.registered_date).toISOString().split('T')[0] : '',
      avatarUrl: row.avatar_url,
      isEmailVerified: row.is_email_verified,
      isPhoneVerified: row.is_phone_verified,
      isIdVerified: row.is_id_verified,
      averageRating: Number(row.average_rating),
      totalReviews: row.total_reviews,
      favorites: row.favorites || []
    }));

    const listings = listingsQuery.rows.map(row => {
      const owner = users.find(u => u.id === row.owner_id);
      return {
        id: row.id,
        title: row.title,
        description: row.description,
        category: row.category,
        subcategory: row.subcategory,
        pricePerDay: Number(row.price_per_day),
        pricePerHour: Number(row.price_per_hour),
        pricingType: row.pricing_type,
        location: {
          city: row.location_city,
          state: row.location_state,
          country: row.location_country,
          latitude: Number(row.location_lat),
          longitude: Number(row.location_lng)
        },
        owner: owner || (users.length > 0 ? users[0] : { id: 'deleted', name: 'Unknown', avatarUrl: '' }),
        images: row.images || [],
        videoUrl: row.video_url,
        isFeatured: row.is_featured,
        boostTier: row.boost_tier_active,
        boostExpires: row.boost_active_until ? new Date(row.boost_active_until).toISOString() : undefined,
        rating: Number(row.rating),
        reviewsCount: row.reviews_count,
        bookedDates: row.booked_dates || [],
        ownerRules: row.owner_rules,
        hasGpsTracker: row.has_gps_tracker,
        hasCommercialInsurance: row.has_commercial_insurance,
        securityDeposit: Number(row.deposit_amount),
        security_deposit: Number(row.deposit_amount),
        operation_mode: row.operation_mode ? (row.operation_mode as any) : undefined,
        item_value: row.item_value ? Number(row.item_value) : undefined,
        listingType: row.listing_type || 'rental',
        operatorLicenseId: row.operator_license_id,
        fuelPolicy: row.fuel_policy,
        skillLevel: row.skill_level,
        whatsIncluded: row.whats_included,
        itinerary: row.itinerary,
        priceUnit: row.price_unit || 'item'
      };
    });

    const bookings = bookingsQuery.rows.map(row => {
      const listing = listings.find(l => l.id === row.listing_id);
      return {
        id: row.id,
        listingId: row.listing_id,
        listing: listing,
        renterId: row.renter_id,
        startDate: row.start_date,
        endDate: row.end_date,
        totalPrice: Number(row.total_price),
        status: row.status,
        protectionType: row.protection_type,
        protectionFee: Number(row.protection_fee),
        paymentMethod: row.payment_method,
        // Payment split fields (from DB or default to 0)
        amountPaidOnline: row.amount_paid_online != null ? Number(row.amount_paid_online) : Number(row.total_price),
        balanceDueOnSite: row.balance_due_on_site != null ? Number(row.balance_due_on_site) : 0,
        // Deposit tracking
        securityDeposit: row.deposit_amount != null ? Number(row.deposit_amount) : (listing?.securityDeposit || 0),
        depositStatus: row.deposit_hold_status || 'held',
        depositHoldStatus: row.deposit_hold_status || 'held',
        // Payment-intent IDs are sensitive Stripe references — do not leak publicly.
        // TODO Sprint 1: expose via /api/user/me only for the booking's renter/host.
        stripeDepositPaymentIntentId: null,
        // Dual-signature fields
        renterSignedAt: row.renter_signed_at ? new Date(row.renter_signed_at).toISOString() : null,
        renterSignatureUrl: row.renter_signature_url || null,
        hostSignedAt: row.host_signed_at ? new Date(row.host_signed_at).toISOString() : null,
        hostSignatureUrl: row.host_signature_url || null,
      };
    }).filter(b => b.listing);

    const logoUrl = logoQuery.rows.length > 0 ? logoQuery.rows[0].value : '';
    const heroSlides = slidesQuery.rows.map(row => ({
      id: row.id,
      title: row.title,
      subtitle: row.subtitle,
      imageUrl: row.image_url
    }));
    const banners = bannersQuery.rows.map(row => ({
      id: row.id,
      title: row.title,
      description: row.description,
      buttonText: row.button_text,
      imageUrl: row.image_url,
      layout: row.layout || 'overlay',
      linkUrl: row.link_url || ''
    }));

    let categoryImages = { ...defaultCategoryImages };
    if (categoryImagesQuery.rows.length > 0) {
      try {
        const dbImages = JSON.parse(categoryImagesQuery.rows[0].value);
        const merged = { ...defaultCategoryImages, ...dbImages };
        categoryImages = {};
        for (const key of Object.keys(defaultCategoryImages)) {
          categoryImages[key] = merged[key] || defaultCategoryImages[key];
        }
      } catch (e) {
        console.error("Error parsing category images:", e);
      }
    }

    const appData = {
      users,
      listings,
      bookings,
      logoUrl,
      heroSlides,
      banners,
      categoryImages,
      conversations: [],
      paymentApiKey: 'pk_live_placeholder'
    };

    return res.status(200).json(appData);
  } catch (error) {
    console.error("Failed to fetch app data:", error);
    return res.status(500).json({ error: "Failed to fetch application data from database." });
  }
}
