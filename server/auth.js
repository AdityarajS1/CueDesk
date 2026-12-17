import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';

const digest = value => createHash('sha256').update(value).digest('hex');
const LOGIN_AGE = 8 * 60 * 60 * 1000;
const COOKIE = 'cuedesk_staff';

export function createAuth({ store, pin, secureCookies, clock }) {
  if (!/^\d{6,12}$/.test(pin ?? '')) throw new Error('STAFF_PIN must be 6 to 12 digits.');
  const cookie = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/' };

  async function signedIn(req) {
    const token = req.cookies[COOKIE];
    return typeof token === 'string' && store.hasLogin(digest(token), clock());
  }

  return {
    signedIn,
    limit: rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      skipSuccessfulRequests: true,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many attempts. Try again in 15 minutes.' }
    }),
    async login(req, res) {
      const provided = req.body?.pin;
      if (typeof provided !== 'string' ||
          !timingSafeEqual(Buffer.from(digest(pin)), Buffer.from(digest(provided)))) {
        return res.status(401).json({ error: 'Incorrect staff PIN. Try again.' });
      }
      const token = randomBytes(32).toString('hex');
      await store.saveLogin(digest(token), new Date(clock() + LOGIN_AGE));
      res.cookie(COOKIE, token, { ...cookie, maxAge: LOGIN_AGE }).json({ staff: true });
    },
    async logout(req, res) {
      const token = req.cookies[COOKIE];
      if (typeof token === 'string') await store.removeLogin(digest(token));
      res.clearCookie(COOKIE, cookie).sendStatus(204);
    },
    async requireStaff(req, res, next) {
      if (await signedIn(req)) return next();
      res.status(401).json({ error: 'Sign in with your staff PIN to continue.' });
    }
  };
}
