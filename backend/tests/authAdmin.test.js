const request = require('supertest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
jest.mock('../db/recheckStore', () => {
  const actual = jest.requireActual('../db/recheckStore');

  return {
    ...actual,
    recheckOpportunity: jest.fn(actual.recheckOpportunity),
  };
});

const { PersistenceError, recheckOpportunity } = require('../db/recheckStore');
const { create, findById } = require('../db/opportunityStore');
const { findUserByEmail } = require('../db/userStore');
const app = require('../app');
const { startOfToday } = require('../utils/dates');
const { connectToDatabase, clearDatabase, disconnectFromDatabase } = require('./database');

describe('coordinator authentication and admin opportunities API', () => {
  let agent;
  let passwordHash;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash('test-password', 4);
  });

  beforeEach(() => {
    return clearDatabase().then(() => {
      process.env.COORDINATOR_USERNAME = 'coordinator';
      process.env.COORDINATOR_PASSWORD_HASH = passwordHash;
      process.env.COORDINATOR_JWT_SECRET = 'test-jwt-secret';
      process.env.COORDINATOR_SIGNUP_CODE = 'private-test-code';
      agent = request.agent(app);
    });
  });

  beforeAll(connectToDatabase, 30000);
  afterAll(disconnectFromDatabase, 30000);

  test('login sets an httpOnly, sameSite cookie and logout clears it', async () => {
    const login = await agent
      .post('/api/login')
      .send({ username: 'coordinator', password: 'test-password' });

    expect(login.status).toBe(200);
    expect(login.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
    expect(login.headers['set-cookie'][0]).toMatch(/SameSite=Strict/i);

    const logout = await agent.post('/api/logout');
    expect(logout.status).toBe(200);
    expect(logout.headers['set-cookie'][0]).toMatch(/coordinatorToken=;/);
  });

  test('marks the authentication cookie secure in production', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
      const login = await request(app)
        .post('/api/login')
        .send({ username: 'coordinator', password: 'test-password' });

      expect(login.status).toBe(200);
      expect(login.headers['set-cookie'][0]).toMatch(/; Secure/i);
    } finally {
      if (previousNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousNodeEnv;
      }
    }
  });

  test('registers a student, normalizes email, and stores only a bcrypt hash', async () => {
    const response = await request(app)
      .post('/api/signup')
      .send({ fullName: '  Ada Lovelace  ', email: 'ADA@example.com', password: 'secure-pass-123' });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
    });
    expect(JSON.stringify(response.body)).not.toContain('password');

    const storedUser = await findUserByEmail('ada@example.com');
    expect(storedUser.role).toBe('student');
    expect(storedUser.password_hash).not.toBe('secure-pass-123');
    await expect(bcrypt.compare('secure-pass-123', storedUser.password_hash)).resolves.toBe(true);

    const duplicate = await request(app)
      .post('/api/signup')
      .send({ fullName: 'Another Name', email: 'ada@example.com', password: 'secure-pass-123' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.message).toMatch(/already exists/);
  });

  test('validates student signup payloads and signs students in with an httpOnly cookie', async () => {
    const invalidPayloads = [
      {},
      { fullName: 'Ada', email: 'not-an-email', password: 'secure-pass-123' },
      { fullName: 'Ada', email: 'ada@example.com', password: 'short' },
      { fullName: 'Ada', email: 'ada@example.com', password: 'x'.repeat(73) },
      { fullName: 'Ada', email: 'ada@example.com', password: 'secure-pass-123', role: 'admin' },
    ];

    for (const payload of invalidPayloads) {
      const invalid = await request(app).post('/api/signup').send(payload);
      expect(invalid.status).toBe(400);
    }

    await request(app)
      .post('/api/signup')
      .send({ fullName: 'Ada Lovelace', email: 'ada@example.com', password: 'secure-pass-123' })
      .expect(201);

    const login = await request(app)
      .post('/api/student/login')
      .send({ email: 'ADA@example.com', password: 'secure-pass-123' });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe('ada@example.com');
    expect(login.headers['set-cookie'][0]).toMatch(/studentToken=/);
    expect(login.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
    expect(login.headers['set-cookie'][0]).toMatch(/SameSite=Strict/i);

    const studentCookie = login.headers['set-cookie'][0]
      .replace(/^studentToken=/, 'coordinatorToken=')
      .split(';')[0];
    const deniedAdminAccess = await request(app)
      .get('/api/admin/opportunities')
      .set('Cookie', studentCookie);
    expect(deniedAdminAccess.status).toBe(401);

    const wrongPassword = await request(app)
      .post('/api/student/login')
      .send({ email: 'ada@example.com', password: 'wrong-password' });
    expect(wrongPassword.status).toBe(401);
  });

  test('coordinator signup verifies the private code before creating coordinator accounts', async () => {
    const basePayload = {
      fullName: 'Grace Hopper',
      email: 'grace@example.com',
      password: 'secure-pass-123',
      confirmPassword: 'secure-pass-123',
    };

    const missingCode = await request(app)
      .post('/api/signup/coordinator')
      .send(basePayload);
    expect(missingCode.status).toBe(400);
    expect(missingCode.body.error.message).toMatch(/access code is required/);

    const wrongCode = await request(app)
      .post('/api/signup/coordinator')
      .send({ ...basePayload, accessCode: 'wrong-code' });
    expect(wrongCode.status).toBe(403);
    expect(wrongCode.body.error.message).toMatch(/invalid coordinator access code/i);
    await expect(findUserByEmail(basePayload.email)).resolves.toBeNull();

    const created = await request(app)
      .post('/api/signup/coordinator')
      .send({ ...basePayload, accessCode: process.env.COORDINATOR_SIGNUP_CODE });
    expect(created.status).toBe(201);
    expect(created.body.user.role).toBe('coordinator');
    expect(JSON.stringify(created.body)).not.toContain(process.env.COORDINATOR_SIGNUP_CODE);

    const storedUser = await findUserByEmail(basePayload.email);
    expect(storedUser.role).toBe('coordinator');
    expect(storedUser.password_hash).not.toBe(basePayload.password);
    await expect(bcrypt.compare(basePayload.password, storedUser.password_hash)).resolves.toBe(true);

    const login = await request(app)
      .post('/api/login')
      .send({ identifier: basePayload.email, password: basePayload.password });
    expect(login.status).toBe(200);
    expect(login.headers['set-cookie'][0]).toMatch(/coordinatorToken=/);
    const coordinatorCookie = login.headers['set-cookie'][0].split(';')[0];
    const allowedAdminAccess = await request(app)
      .get('/api/admin/opportunities')
      .set('Cookie', coordinatorCookie);
    expect(allowedAdminAccess.status).toBe(200);

    const rejectedStudentLogin = await request(app)
      .post('/api/student/login')
      .send({ email: basePayload.email, password: basePayload.password });
    expect(rejectedStudentLogin.status).toBe(401);

    const duplicate = await request(app)
      .post('/api/signup/coordinator')
      .send({ ...basePayload, accessCode: process.env.COORDINATOR_SIGNUP_CODE });
    expect(duplicate.status).toBe(409);
  });

  test('student signup cannot assign coordinator privileges or sign in as coordinator', async () => {
    const created = await request(app)
      .post('/api/signup/student')
      .send({
        fullName: 'Katherine Johnson',
        email: 'katherine@example.com',
        password: 'secure-pass-123',
        confirmPassword: 'secure-pass-123',
        role: 'coordinator',
      });
    expect(created.status).toBe(400);

    const valid = await request(app)
      .post('/api/signup/student')
      .send({
        fullName: 'Katherine Johnson',
        email: 'katherine@example.com',
        password: 'secure-pass-123',
        confirmPassword: 'secure-pass-123',
      });
    expect(valid.status).toBe(201);
    expect(valid.body.user.role).toBe('student');

  });

  test('rejects invalid credentials and protects admin routes from missing or invalid cookies', async () => {
    const unknownField = await request(app)
      .post('/api/login')
      .send({ username: 'coordinator', password: 'test-password', role: 'admin' });
    expect(unknownField.status).toBe(400);

    const oversizedPassword = await request(app)
      .post('/api/login')
      .send({ username: 'coordinator', password: 'x'.repeat(1025) });
    expect(oversizedPassword.status).toBe(400);

    const badLogin = await request(app)
      .post('/api/login')
      .send({ username: 'coordinator', password: 'wrong-password' });
    expect(badLogin.status).toBe(401);

    const missingCookie = await request(app).get('/api/admin/opportunities');
    expect(missingCookie.status).toBe(401);

    const unauthorizedCreate = await request(app)
      .post('/api/admin/opportunities')
      .send({});
    expect(unauthorizedCreate.status).toBe(401);

    const unauthorizedUpdate = await request(app)
      .put('/api/admin/opportunities/0123456789abcdef01234567')
      .send({});
    expect(unauthorizedUpdate.status).toBe(401);

    const unauthorizedDelete = await request(app)
      .delete('/api/admin/opportunities/0123456789abcdef01234567');
    expect(unauthorizedDelete.status).toBe(401);

    const unauthorizedRecheck = await request(app)
      .put('/api/admin/opportunities/0123456789abcdef01234567/recheck');
    expect(unauthorizedRecheck.status).toBe(401);

    const invalidCookie = await request(app)
      .get('/api/admin/opportunities')
      .set('Cookie', 'coordinatorToken=invalid');
    expect(invalidCookie.status).toBe(401);

    const wrongAlgorithm = jwt.sign(
      { username: 'coordinator' },
      process.env.COORDINATOR_JWT_SECRET,
      { algorithm: 'HS384' }
    );
    const rejectedAlgorithm = await request(app)
      .get('/api/admin/opportunities')
      .set('Cookie', `coordinatorToken=${wrongAlgorithm}`);
    expect(rejectedAlgorithm.status).toBe(401);
  });

  test('admin listing includes non-current records and applies the optional status filter', async () => {
    const record = await create({
      title: 'Archived opportunity',
      organizer: 'Example University',
      officialUrl: 'https://example.edu/archived',
      type: 'hackathon',
      mode: 'online',
      eligibilityNotes: 'Open to students',
      deadline: new Date('2020-01-01'),
      lastChecked: startOfToday(),
      status: 'archived',
    });
    await agent.post('/api/login')
      .send({ username: 'coordinator', password: 'test-password' });

    const all = await agent.get('/api/admin/opportunities');
    expect(all.status).toBe(200);
    expect(all.body).toHaveLength(1);
    expect(all.body[0]._id).toBe(record._id);

    const archived = await agent.get('/api/admin/opportunities?status=archived');
    expect(archived.body).toHaveLength(1);
    expect(archived.body[0].status).toBe('archived');
  });

  test('creates and updates only valid opportunities and supports deletion', async () => {
    const valid = {
      title: 'Student Hackathon',
      organizer: 'Example University',
      officialUrl: 'https://example.edu/hackathon',
      type: 'hackathon',
      mode: 'online',
      eligibilityNotes: 'Open to students',
      deadline: '2027-01-01',
      lastChecked: startOfToday().toISOString(),
    };
    await agent.post('/api/login')
      .send({ username: 'coordinator', password: 'test-password' });

    const created = await agent.post('/api/admin/opportunities').send(valid);
    expect(created.status).toBe(201);
    expect(created.body.title).toBe(valid.title);

    const invalid = await agent.post('/api/admin/opportunities')
      .send({ ...valid, officialUrl: 'javascript:alert(1)' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.message).toBe('Invalid opportunity data');
    expect(JSON.stringify(invalid.body)).not.toMatch(/ValidationError|stack/i);

    const unexpectedField = await agent.post('/api/admin/opportunities')
      .send({ ...valid, createdAt: '2020-01-01' });
    expect(unexpectedField.status).toBe(400);
    expect(unexpectedField.body.error.message).toMatch(/unsupported fields/);

    const missingField = await agent.post('/api/admin/opportunities')
      .send({
        title: valid.title,
        organizer: valid.organizer,
        officialUrl: valid.officialUrl,
        type: valid.type,
        mode: valid.mode,
        deadline: valid.deadline,
        lastChecked: valid.lastChecked,
      });
    expect(missingField.status).toBe(400);

    const futureLastChecked = await agent.post('/api/admin/opportunities')
      .send({ ...valid, lastChecked: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() });
    expect(futureLastChecked.status).toBe(400);

    const incomplete = await agent.put(`/api/admin/opportunities/${created.body._id}`)
      .send({ title: 'Incomplete replacement' });
    expect(incomplete.status).toBe(400);

    const updated = await agent.put(`/api/admin/opportunities/${created.body._id}`)
      .send({ ...valid, title: 'Updated Hackathon', status: 'archived' });
    expect(updated.status).toBe(200);
    expect(updated.body.title).toBe('Updated Hackathon');
    expect(updated.body.status).toBe('archived');

    const restored = await agent.put(`/api/admin/opportunities/${created.body._id}`)
      .send({ ...valid, title: 'Updated Hackathon', status: 'active' });
    expect(restored.status).toBe(200);
    expect(restored.body.status).toBe('active');

    const deleted = await agent.delete(`/api/admin/opportunities/${created.body._id}`);
    expect(deleted.status).toBe(204);
  });

  test('rechecks an opportunity by setting lastChecked to the start of today', async () => {
    const record = await create({
      title: 'Student Hackathon',
      organizer: 'Example University',
      officialUrl: 'https://example.edu/hackathon',
      type: 'hackathon',
      mode: 'online',
      eligibilityNotes: 'Open to students',
      deadline: '2027-01-01',
      lastChecked: '2026-11-01',
    });
    await agent.post('/api/login')
      .send({ username: 'coordinator', password: 'test-password' });

    const response = await agent.put(`/api/admin/opportunities/${record._id}/recheck`);

    expect(response.status).toBe(200);
    expect(response.body.lastChecked).toBe(startOfToday().toISOString());
    expect(recheckOpportunity).toHaveBeenCalledWith(
      record._id,
      startOfToday().toISOString().slice(0, 10)
    );
    const updated = await findById(record._id);
    expect(updated.lastChecked).toBe(startOfToday().toISOString());
  });

  test('returns service unavailable and leaves the listing unchanged if PostgreSQL persistence fails', async () => {
    const record = await create({
      title: 'Student Hackathon',
      organizer: 'Example University',
      officialUrl: 'https://example.edu/hackathon',
      type: 'hackathon',
      mode: 'online',
      eligibilityNotes: 'Open to students',
      deadline: '2027-01-01',
      lastChecked: '2026-11-01',
    });
    await agent.post('/api/login')
      .send({ username: 'coordinator', password: 'test-password' });
    recheckOpportunity.mockRejectedValueOnce(
      new PersistenceError('Could not persist opportunity re-check')
    );
    const logError = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const response = await agent.put(`/api/admin/opportunities/${record._id}/recheck`);
      const privateLog = logError.mock.calls.map(([line]) => String(line)).join('\n');

      expect(response.status).toBe(503);
      expect(response.body.error.message).toBe('Service temporarily unavailable. Please try again later.');
      expect(privateLog).toContain('dependency=PostgreSQL');
      expect(privateLog).toContain('failure=database_operation_failed');
      const unchanged = await findById(record._id);
      expect(unchanged.lastChecked).toBe(new Date('2026-11-01T00:00:00.000Z').toISOString());
    } finally {
      logError.mockRestore();
    }
  });
});
