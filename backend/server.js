
require('dotenv').config();

const app = require('./app');
const { migrate } = require('./db/migrate');
const { closePool } = require('./db/pool');

const REQUIRED_ENV_VARS = [
  'DATABASE_URL',
  'COORDINATOR_USERNAME',
  'COORDINATOR_PASSWORD_HASH',
  'COORDINATOR_JWT_SECRET',
];

function validateConfig() {
  const missing = REQUIRED_ENV_VARS.filter(
    (name) => !process.env[name] || !process.env[name].trim()
  );

  if (missing.length > 0) {
    throw new Error(
      `Startup configuration check failed: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing`
    );
  }
}

async function start() {
  validateConfig();

  try {
    await migrate();
  } catch (error) {
    await closePool();
    throw error;
  }

  const port = process.env.PORT || 5000;
  return app.listen(port, () => {
    console.log(`HackHunt API listening on port ${port}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    if (
      error.code === 'ECONNREFUSED' ||
      (Array.isArray(error.errors) &&
        error.errors.some((connectionError) => connectionError.code === 'ECONNREFUSED'))
    ) {
      console.error(
        'PostgreSQL is not accepting connections. Start Docker Desktop, then run "docker compose up -d postgres" from the repository root. For Node running on Windows, backend/.env must use localhost:5432 in DATABASE_URL.'
      );
    }

    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { app, start, validateConfig };
