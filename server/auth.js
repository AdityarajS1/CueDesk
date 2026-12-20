import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';

const digest = value => createHash('sha256').update(value).digest('hex');
const LOGIN_AGE = 8 * 60 * 60 * 1000;
const OTP_AGE = 5 * 60 * 1000;
const COOKIE = 'cuedesk_session';
const validMobile = mobile => /^\+?[1-9]\d{7,14}$/.test(mobile);
const normalizeMobile = mobile => mobile.trim().replace(/[\s()-]/g, '');
const matches = (expected, supplied) =>
  timingSafeEqual(Buffer.from(digest(expected)), Buffer.from(digest(supplied)));

export function createAuth({ store, secureCookies, clock }) {
  const cookie = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/' };

  async function actor(req) {
    const token = req.cookies[COOKIE];
    if (typeof token !== 'string') return null;
    const login = await store.getLogin(digest(token), clock());
    if (!login) return null;
    if (login.role === 'staff') return { type: 'staff', username: 'admin' };
    const user = await store.findUser(login.accountId);
    return user ? { type: 'customer', name: user.name, mobile: user.mobile } : null;
  }

  async function issueSession(res, role, accountId = null) {
    const token = randomBytes(32).toString('hex');
    await store.saveLogin(digest(token), new Date(clock() + LOGIN_AGE), role, accountId);
    res.cookie(COOKIE, token, { ...cookie, maxAge: LOGIN_AGE });
  }

  async function issueOtp(res, mobile, purpose, name = null) {
    const code = String(randomInt(100000, 1000000));
    await store.issueOtp(mobile, purpose, name, digest(mobile + ':' + purpose + ':' + code),
      new Date(clock() + OTP_AGE));
    // SMS delivery is not configured; expose a short-lived code for local/demo use.
    res.json({ demoOtp: code, message: 'SMS is not configured. Use this development OTP within 5 minutes.' });
  }

  async function requireStaff(req, res, next) {
    if ((await actor(req))?.type === 'staff') return next();
    res.status(401).json({ error: 'Staff sign-in is required for this action.' });
  }

  async function requireCustomer(req, res, next) {
    const account = await actor(req);
    if (account?.type === 'customer') {
      req.account = account;
      return next();
    }
    res.status(401).json({ error: 'Sign in with a customer account to book a table.' });
  }

  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many attempts. Try again in 15 minutes.' }
  });

  return {
    actor,
    limit,
    async staffLogin(req, res) {
      const { username, password } = req.body ?? {};
      if (typeof username !== 'string' || typeof password !== 'string' ||
          !matches('admin', username) || !matches('admin', password)) {
        return res.status(401).json({ error: 'Incorrect staff username or password.' });
      }
      await issueSession(res, 'staff');
      res.json({ account: { type: 'staff', username: 'admin' } });
    },
    async requestRegistration(req, res) {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const mobile = typeof req.body?.mobile === 'string' ? normalizeMobile(req.body.mobile) : '';
      if (!name || name.length > 80 || !validMobile(mobile)) {
        return res.status(400).json({ error: 'Enter a name (up to 80 characters) and a valid mobile number.' });
      }
      if (await store.findUser(mobile)) {
        return res.status(409).json({ error: 'An account already uses this mobile number. Sign in instead.' });
      }
      await issueOtp(res, mobile, 'register', name);
    },
    async verifyRegistration(req, res) {
      const mobile = typeof req.body?.mobile === 'string' ? normalizeMobile(req.body.mobile) : '';
      const code = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
      if (!validMobile(mobile) || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ error: 'Enter a valid mobile number and six-digit OTP.' });
      }
      const codeDigest = digest(mobile + ':register:' + code);
      const challenge = await store.consumeOtp(mobile, 'register', codeDigest, clock());
      if (!challenge) {
        await store.failOtp(mobile, 'register', clock());
        return res.status(401).json({ error: 'OTP is invalid, expired or already used. Request a new one.' });
      }
      try {
        const user = await store.createUser(challenge.name, mobile, clock());
        return res.status(201).json({ user });
      } catch (error) {
        if (error.code === 11000) {
          return res.status(409).json({ error: 'An account already uses this mobile number. Sign in instead.' });
        }
        throw error;
      }
    },
    async requestCustomerLogin(req, res) {
      const mobile = typeof req.body?.mobile === 'string' ? normalizeMobile(req.body.mobile) : '';
      if (!validMobile(mobile)) return res.status(400).json({ error: 'Enter a valid mobile number.' });
      const user = await store.findUser(mobile);
      if (!user) return res.status(404).json({ error: 'No verified account uses this mobile number.' });
      await issueOtp(res, mobile, 'login');
    },
    async verifyCustomerLogin(req, res) {
      const mobile = typeof req.body?.mobile === 'string' ? normalizeMobile(req.body.mobile) : '';
      const code = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
      if (!validMobile(mobile) || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ error: 'Enter a valid mobile number and six-digit OTP.' });
      }
      const codeDigest = digest(mobile + ':login:' + code);
      const challenge = await store.consumeOtp(mobile, 'login', codeDigest, clock());
      if (!challenge) {
        await store.failOtp(mobile, 'login', clock());
        return res.status(401).json({ error: 'OTP is invalid, expired or already used. Request a new one.' });
      }
      const user = await store.findUser(mobile);
      if (!user) return res.status(401).json({ error: 'No verified account uses this mobile number.' });
      await issueSession(res, 'customer', mobile);
      res.json({ account: { type: 'customer', name: user.name, mobile: user.mobile } });
    },
    async logout(req, res) {
      const token = req.cookies[COOKIE];
      if (typeof token === 'string') await store.removeLogin(digest(token));
      res.clearCookie(COOKIE, cookie).sendStatus(204);
    },
    requireStaff,
    requireCustomer
  };
}
