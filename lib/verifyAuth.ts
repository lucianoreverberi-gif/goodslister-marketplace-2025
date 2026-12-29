/**
 * Shared Firebase ID-token verifier for Vercel serverless endpoints.
 *
 * Why this exists
 * ---------------
 * Before Dec 2026 every /api endpoint trusted user/renter/owner IDs from the
 * request body. An overnight scripted scan exploited this to spam 7 fake
 * $10 bookings attributed to user-3 (the admin). The Dec 19 audit found 23
 * endpoints with the same class of hole.
 *
 * This helper lets each endpoint ask "who is actually calling me?" by reading
 * a Firebase ID token from the Authorization header and verifying it with
 * firebase-admin. If the token is valid, the endpoint should IGNORE any
 * userId/renterId/ownerId in the request body and use the token's uid instead.
 *
 * Graceful rollout
 * ----------------
 * firebase-admin needs a service-account JSON that is sent in a single env var,
 * FIREBASE_SERVICE_ACCOUNT. Until that env var is set on Vercel, the helper
 * returns null and the endpoint falls back to today's (unsafe) body-trust
 * behaviour. That way we can ship this code now without breaking production,
 * then flip the switch (add the env var + update the frontend to send tokens)
 * in a separate follow-up.
 *
 * Usage inside an endpoint
 * ------------------------
 *   import { tryVerifyAuth } from '../../lib/verifyAuth';
 *   const authed = await tryVerifyAuth(req);
 *   const effectiveUserId = authed?.uid ?? req.body.userId; // prefer token
 *
 *   if (!authed && process.env.FIREBASE_SERVICE_ACCOUNT) {
 *     // Enforcement mode: we have Firebase Admin configured but the caller
 *     // sent no valid token. Reject.
 *     return res.status(401).json({ error: 'Authentication required' });
 *   }
 *
 * Setup (one-time)
 * ----------------
 * 1) Firebase Console → Project settings → Service accounts → Generate new
 *    private key. Download the JSON file.
 * 2) Vercel → Project → Settings → Environment Variables → Add
 *    FIREBASE_SERVICE_ACCOUNT with the ENTIRE JSON file content pasted as the
 *    value (one big minified JSON string is fine). Apply to Production,
 *    Preview, and Development.
 * 3) Redeploy. From that point tryVerifyAuth() starts returning real uids for
 *    callers that pass Authorization: Bearer <firebase-id-token>.
 *
 * The frontend wiring (sending tokens) lands in a follow-up PR.
 */

import type { VercelRequest } from '@vercel/node';

export interface AuthedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

// Lazy module-level cache. Firebase Admin initialisation is expensive and
// cold-start sensitive, so we do it at most once per lambda container.
let adminAppPromise: Promise<any> | null = null;

async function getAdminAuth(): Promise<any | null> {
  const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!serviceAccountRaw) return null;

  if (!adminAppPromise) {
    adminAppPromise = (async () => {
      try {
        // Dynamic import keeps firebase-admin out of the cold-start path for
        // endpoints that never touch auth, and avoids bundler trouble.
        const admin = await import('firebase-admin');
        const defaultApp = admin.apps?.[0];
        if (defaultApp) return admin.auth(defaultApp);

        let serviceAccount: any;
        try {
          serviceAccount = JSON.parse(serviceAccountRaw);
        } catch (e) {
          console.error('[verifyAuth] FIREBASE_SERVICE_ACCOUNT is set but not valid JSON');
          return null;
        }

        const app = admin.initializeApp({
          credential: admin.credential.cert(serviceAccount as any),
        });
        return admin.auth(app);
      } catch (e: any) {
        console.error('[verifyAuth] failed to initialise firebase-admin:', e?.message);
        return null;
      }
    })();
  }

  return adminAppPromise;
}

/**
 * Try to verify a Firebase ID token from the Authorization header.
 * Returns the authed user on success, or null if:
 *   - firebase-admin is not configured (FIREBASE_SERVICE_ACCOUNT unset), OR
 *   - no Authorization: Bearer <token> header was sent, OR
 *   - the token is expired, revoked, malformed or otherwise invalid.
 *
 * Does NOT throw on auth failure — callers decide the enforcement policy
 * based on whether they're in rollout mode or hard mode.
 */
export async function tryVerifyAuth(req: VercelRequest): Promise<AuthedUser | null> {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  const header = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!header || typeof header !== 'string') return null;

  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;

  const adminAuth = await getAdminAuth();
  if (!adminAuth) return null;

  try {
    const decoded = await adminAuth.verifyIdToken(token, /*checkRevoked*/ false);
    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch (e: any) {
    console.warn('[verifyAuth] token rejected:', e?.message || 'unknown');
    return null;
  }
}

/**
 * Convenience: returns true when Firebase Admin is configured and we should
 * be in enforcement mode. Endpoints can branch on this to return 401 instead
 * of accepting a body-supplied userId.
 */
export function isAuthEnforced(): boolean {
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT);
}

/**
 * Pulls the effective user id for an endpoint. Prefers the verified token
 * uid; falls back to the explicit body/header userId (backward-compat mode).
 * Logs a structured warning when it falls back, so forensic work has a
 * breadcrumb.
 */
export function effectiveUserId(
  authed: AuthedUser | null,
  fallback: string | null | undefined,
  endpointName: string,
  req: VercelRequest,
): string | null {
  if (authed?.uid) return authed.uid;
  if (!fallback) return null;
  if (!isAuthEnforced()) {
    // Expected during rollout — do not log at warn severity to avoid noise.
    return fallback;
  }
  // Enforcement mode but no token present and body-supplied id was used.
  // Shouldn't happen if frontend is wired correctly — flag it loudly.
  const ip = (req.headers['x-forwarded-for'] as string | undefined) || null;
  console.warn(`[${endpointName}] auth enforced but falling back to body userId`, {
    fallback,
    ip,
  });
  return fallback;
}
