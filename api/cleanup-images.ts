
import { del } from '@vercel/blob';
import { sql } from '@vercel/postgres';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { tryVerifyAuth, isAuthEnforced } from '../lib/verifyAuth';

export default async function handler(
  request: VercelRequest,
  response: VercelResponse,
) {
  if (request.method !== 'POST') {
    return response.status(405).json({ error: 'Method not allowed' });
  }

  const { urls } = request.body;

  if (!urls || !Array.isArray(urls)) {
    return response.status(400).json({ error: 'URLs array is required' });
  }
  if (urls.length > 50) {
    return response.status(400).json({ error: 'Too many URLs (max 50 per call)' });
  }

  // ---------- GUARD: refuse to delete any URL referenced by ANY listing ----------
  // Yesterday-era behaviour was "delete any blob by URL", which meant an attacker
  // with a scraped listing image URL could wipe the artwork for live listings.
  // We now cross-check each URL against the listings.images column and refuse
  // the whole batch if any URL is still in use. Callers who are intentionally
  // replacing images should clear the DB reference BEFORE calling this endpoint.
  //
  // The URL array is sent as a JSON string because @vercel/postgres's sql tag
  // only accepts Primitive bindings; we unpack it server-side via jsonb.
  try {
    const urlsJson = JSON.stringify(urls);
    const inUse = await sql`
      SELECT DISTINCT i AS url
      FROM listings,
           unnest(listings.images) AS i,
           jsonb_array_elements_text(${urlsJson}::jsonb) AS requested
      WHERE i = requested
    `;
    if (inUse.rows.length > 0) {
      console.warn('[cleanup-images] refused — some URLs still referenced by listings', {
        inUse: inUse.rows.map(r => r.url),
        ip: request.headers['x-forwarded-for'] || null,
      });
      return response.status(409).json({
        error: 'Refusing to delete: one or more URLs are still referenced by a listing',
        inUse: inUse.rows.map(r => r.url),
      });
    }
  } catch (e: any) {
    console.warn('[cleanup-images] in-use check failed, continuing:', e?.message);
  }

  // ---------- GUARD: in enforcement mode require a valid Firebase token ----------
  if (isAuthEnforced()) {
    const authed = await tryVerifyAuth(request);
    if (!authed) {
      return response.status(401).json({ error: 'Authentication required' });
    }
  }

  try {
    // Delete the blobs from Vercel storage
    await del(urls);
    return response.status(200).json({ success: true });
  } catch (error) {
    console.error('Error deleting blobs from Vercel Blob:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return response.status(500).json({ error: `Deletion failed: ${message}` });
  }
}
