
require('dotenv').config();

const app = require('./app');
const { migrate } = require('./db/migrate');
const { closePool } = require('./db/pool');
const { logDatabaseFailure } = require('./utils/databaseErrors');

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
    if (!logDatabaseFailure(error)) {
      console.error(error.message);
    }

    process.exitCode = 1;
  });
}

module.exports = { app, start, validateConfig };
