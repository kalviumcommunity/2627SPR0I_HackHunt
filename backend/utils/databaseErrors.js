const CONNECTION_FAILURES = {
  ECONNREFUSED: 'connection_refused',
  ECONNRESET: 'connection_reset',
  ETIMEDOUT: 'connection_timeout',
  ENOTFOUND: 'host_unavailable',
  EHOSTUNREACH: 'host_unreachable',
};

function findFailure(error, visited = new Set()) {
  if (!error || typeof error !== 'object' || visited.has(error)) {
    return null;
  }
  visited.add(error);

  if (Object.prototype.hasOwnProperty.call(CONNECTION_FAILURES, error.code)) {
    return CONNECTION_FAILURES[error.code];
  }
  if (typeof error.code === 'string') {
    if (error.code.startsWith('08')) {
      return 'connection_failure';
    }
    if (error.code.startsWith('53')) {
      return 'database_unavailable';
    }
    if (['57P01', '57P02', '57P03'].includes(error.code)) {
      return 'database_shutdown';
    }
    if (/^[0-9A-Z]{5}$/.test(error.code)) {
      return 'database_operation_failed';
    }
  }

  const causeFailure = findFailure(error.cause, visited);
  if (causeFailure) {
    return causeFailure;
  }

  if (Array.isArray(error.errors)) {
    for (const nestedError of error.errors) {
      const nestedFailure = findFailure(nestedError, visited);
      if (nestedFailure) {
        return nestedFailure;
      }
    }
  }

  return error.name === 'PersistenceError' ? 'database_operation_failed' : null;
}

function getDatabaseFailure(error) {
  return findFailure(error);
}

function logDatabaseFailure(error, fallback = null) {
  const failure = getDatabaseFailure(error) || fallback;
  if (!failure) {
    return null;
  }

  const environment = ['development', 'test', 'production'].includes(process.env.NODE_ENV)
    ? process.env.NODE_ENV
    : 'local';

  console.error(`[ERROR] dependency=PostgreSQL failure=${failure} environment=${environment}`);
  return failure;
}

module.exports = { getDatabaseFailure, logDatabaseFailure };
