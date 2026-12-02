const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { COOKIE_NAME } = require('../middleware/auth');
const { createUser, findUserByEmail } = require('../db/userStore');

const router = express.Router();
const STUDENT_COOKIE_NAME = 'studentToken';

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: 'Too many login attempts' } },
});
const signupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: 'Too many signup attempts' } },
});
const coordinatorSignupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: 'Too many signup attempts' } },
});
const studentLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: 'Too many login attempts' } },
});

function isObjectBody(body, allowedFields) {
  return body
    && typeof body === 'object'
    && !Array.isArray(body)
    && !Object.keys(body).some((key) => !allowedFields.includes(key));
}

function validEmail(email) {
  return typeof email === 'string'
    && email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validSignupFields(body, allowedFields, requireConfirmation) {
  const { fullName, email, password, confirmPassword } = body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : email;
  if (!isObjectBody(body, allowedFields)) {
    return { error: 'Signup data contains unsupported fields' };
  }
  if (typeof fullName !== 'string' || fullName.trim().length < 1 || fullName.trim().length > 100) {
    return { error: 'Enter your full name.' };
  }
  if (!validEmail(normalizedEmail)) {
    return { error: 'Enter a valid email address.' };
  }
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return { error: 'Password must be 8 to 72 bytes.' };
  }
  if ((requireConfirmation || confirmPassword !== undefined)
    && (typeof confirmPassword !== 'string' || confirmPassword !== password)) {
    return { error: 'Passwords do not match.' };
  }
  return { fullName: fullName.trim(), email: normalizedEmail, password };
}

function accessCodeMatches(submittedCode, configuredCode) {
  const submitted = Buffer.from(submittedCode);
  const configured = Buffer.from(configuredCode);
  return submitted.length === configured.length && crypto.timingSafeEqual(submitted, configured);
}

function registerStudent(req, res, next, requireConfirmation) {
  const fields = validSignupFields(
    req.body,
    ['fullName', 'email', 'password', 'confirmPassword'],
    requireConfirmation
  );
  if (fields.error) {
    return res.status(400).json({ error: { message: fields.error } });
  }

  return createUserAccount(fields, 'student', res, next);
}

async function createUserAccount(fields, role, res, next) {
  try {
    const user = await createUser({
      fullName: fields.fullName,
      email: fields.email,
      passwordHash: await bcrypt.hash(fields.password, 12),
      role,
    });
    return res.status(201).json({
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: { message: 'An account with this email already exists' } });
    }
    return next(error);
  }
}

router.post('/signup', signupLimiter, (req, res, next) => registerStudent(req, res, next, false));
router.post('/signup/student', signupLimiter, (req, res, next) => registerStudent(req, res, next, true));

router.post('/signup/coordinator', coordinatorSignupLimiter, async (req, res, next) => {
  const fields = validSignupFields(
    req.body,
    ['fullName', 'email', 'password', 'confirmPassword', 'accessCode'],
    true
  );
  if (fields.error) {
    return res.status(400).json({ error: { message: fields.error } });
  }
  if (typeof req.body.accessCode !== 'string' || req.body.accessCode.length === 0) {
    return res.status(400).json({ error: { message: 'Coordinator access code is required.' } });
  }

  const configuredCode = process.env.COORDINATOR_SIGNUP_CODE;
  if (!configuredCode) {
    return res.status(503).json({ error: { message: 'Coordinator signup is not configured.' } });
  }
  if (!accessCodeMatches(req.body.accessCode, configuredCode)) {
    return res.status(403).json({ error: { message: 'Invalid coordinator access code.' } });
  }

  return createUserAccount(fields, 'coordinator', res, next);
});

router.post('/student/login', studentLoginLimiter, async (req, res, next) => {
  const { email, password } = req.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : email;
  if (!isObjectBody(req.body, ['email', 'password'])
    || !validEmail(normalizedEmail)
    || typeof password !== 'string'
    || password.length === 0
    || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ error: { message: 'Enter a valid email and password' } });
  }

  const jwtSecret = process.env.COORDINATOR_JWT_SECRET;
  if (!jwtSecret) {
    return res.status(500).json({ error: { message: 'Authentication is not configured' } });
  }

  try {
    const user = await findUserByEmail(normalizedEmail);
    if (!user || user.role !== 'student' || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: { message: 'Invalid email or password' } });
    }

    const token = jwt.sign(
      { userId: user.id, role: user.role },
      jwtSecret,
      { expiresIn: '7d' }
    );
    res.cookie(STUDENT_COOKIE_NAME, token, {
      ...cookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    return res.json({
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  const { COORDINATOR_USERNAME, COORDINATOR_PASSWORD_HASH, COORDINATOR_JWT_SECRET } = process.env;
  const credentials = req.body;
  const allowedFields = ['username', 'email', 'identifier', 'password'];
  if (!isObjectBody(credentials, allowedFields)
    || !['username', 'email', 'identifier'].some((field) => Object.prototype.hasOwnProperty.call(credentials, field))
    || Object.keys(credentials).filter((field) => field !== 'password').length !== 1) {
    return res.status(400).json({ error: { message: 'Email or username and password are required' } });
  }

  const identifier = credentials.identifier || credentials.email || credentials.username;
  const { password } = credentials;
  if (typeof identifier !== 'string'
    || identifier.length === 0
    || identifier.length > 254
    || typeof password !== 'string'
    || password.length === 0
    || Buffer.byteLength(password, 'utf8') > 1024
    || (credentials.email && !validEmail(credentials.email))) {
    return res.status(400).json({ error: { message: 'Enter valid login credentials' } });
  }

  try {
    if (validEmail(identifier)) {
      if (!COORDINATOR_JWT_SECRET) {
        return res.status(500).json({ error: { message: 'Coordinator authentication is not configured' } });
      }
      const user = await findUserByEmail(identifier.trim().toLowerCase());
      if (!user || user.role !== 'coordinator' || !(await bcrypt.compare(password, user.password_hash))) {
        return res.status(401).json({ error: { message: 'Invalid email or password' } });
      }

      const token = jwt.sign(
        { userId: user.id, role: user.role },
        COORDINATOR_JWT_SECRET,
        { expiresIn: '8h' }
      );
      res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: 8 * 60 * 60 * 1000 });
      return res.json({
        user: { id: user.id, fullName: user.full_name, email: user.email, role: user.role },
      });
    }

    if (!COORDINATOR_USERNAME || !COORDINATOR_PASSWORD_HASH || !COORDINATOR_JWT_SECRET) {
      return res.status(500).json({ error: { message: 'Coordinator authentication is not configured' } });
    }
    const passwordMatches = await bcrypt.compare(password, COORDINATOR_PASSWORD_HASH);
    if (identifier !== COORDINATOR_USERNAME || !passwordMatches) {
      return res.status(401).json({ error: { message: 'Invalid username or password' } });
    }

    const token = jwt.sign(
      { username: COORDINATOR_USERNAME, role: 'coordinator' },
      COORDINATOR_JWT_SECRET,
      { expiresIn: '8h' }
    );
    res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: 8 * 60 * 60 * 1000 });
    return res.json({ message: 'Logged in' });
  } catch (error) {
    return next(error);
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, cookieOptions());
  return res.json({ message: 'Logged out' });
});

module.exports = router;
