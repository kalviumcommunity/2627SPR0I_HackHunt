const request = require('supertest');
const { app } = require('../server');
const { setPool } = require('../db/pool');

describe('GET /health', () => {
  test('returns the healthy status', async () => {
    await request(app)
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  test('returns a generic 503 and logs only redacted PostgreSQL outage details', async () => {
    const secretConnection = 'postgresql://private-user:private-password@private-db.example:5432/hackhunt';
    const databaseError = Object.assign(
      new Error(`connect ECONNREFUSED ${secretConnection}`),
      { code: 'ECONNREFUSED' }
    );
    const query = jest.fn().mockRejectedValue(databaseError);
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    setPool({ query });

    try {
      const response = await request(app).get('/api/opportunities');
      const serializedResponse = JSON.stringify(response.body);
      const privateLog = log.mock.calls.map(([line]) => String(line)).join('\n');

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        error: { message: 'Service temporarily unavailable. Please try again later.' },
      });
      expect(serializedResponse).not.toMatch(/DATABASE_URL|private-user|private-password|private-db|stack|Error:/i);
      expect(privateLog).toContain('dependency=PostgreSQL');
      expect(privateLog).toContain('failure=connection_refused');
      expect(privateLog).not.toContain('private-password');
      expect(privateLog).not.toContain(secretConnection);
    } finally {
      setPool(undefined);
      log.mockRestore();
    }
  });

  test('returns generic client errors for malformed and oversized JSON without stack traces', async () => {
    const malformed = await request(app)
      .post('/api/login')
      .set('Content-Type', 'application/json')
      .send('{"username":');

    expect(malformed.status).toBe(400);
    expect(malformed.body.error.message).toBe('Invalid JSON body');
    expect(JSON.stringify(malformed.body)).not.toMatch(/SyntaxError|stack/i);

    const oversized = await request(app)
      .post('/api/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ value: 'x'.repeat(101 * 1024) }));

    expect(oversized.status).toBe(413);
    expect(oversized.body.error.message).toBe('Request body too large');
    expect(JSON.stringify(oversized.body)).not.toMatch(/stack|PayloadTooLargeError/i);
  });

  test('does not grant cross-origin access to untrusted origins', async () => {
    const response = await request(app)
      .get('/health')
      .set('Origin', 'https://untrusted.example');

    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});
