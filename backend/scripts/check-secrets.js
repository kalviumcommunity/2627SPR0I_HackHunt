const { execFileSync } = require('child_process');

const PLACEHOLDERS = new Set([
  'changeme',
  'example',
  'hackhunt',
  'password',
  'placeholder',
  'replace-me',
  'secret',
  'test',
  'user',
]);

const DATABASE_URL = /\b(?:DATABASE_URL|TEST_DATABASE_URL)\s*[:=]\s*(['"]?)(postgres(?:ql)?:\/\/[^\s'"`]+)\1/gi;
const POSTGRES_CONNECTION = /postgres(?:ql)?:\/\/[^\s'"`]+/gi;
const URL_USERINFO = /:\/\/([^/@\s]+)@/;
const PASSWORD_ASSIGNMENT = new RegExp(String.raw`(?:\b|_)(?:[A-Z0-9]+[_-])*(?:password|passwd|pwd)(?:[_-][A-Z0-9]+)*\b\s*[:=]\s*(?:(['"])([^'"\r\n]{8,})\1|([^\s,;#]{8,}))`, 'gi');
const TOKEN_ASSIGNMENT = new RegExp(String.raw`(?:\b|_)(?:[A-Z0-9]+[_-])*(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|jwt[_-]?secret|secret|token)(?:[_-][A-Z0-9]+)*\b\s*[:=]\s*(?:(['"])([^'"\r\n]{12,})\1|([^\s,;#]{12,}))`, 'gi');
const TOKEN_PREFIX = new RegExp(String.raw`\b(?:ghp_|github_pat_|sk_live_|sk_test_)[A-Za-z0-9_-]{12,}\b`, 'g');
const IGNORED_PATH = /^(?:docs\/|.*\/(?:tests?|fixtures?)\/)|(?:^|\/)\.env(?:\.[^/]*)?\.example$|(?:^|\/)(?:README|SETUP)(?:\.[^/]*)?$/i;

function isPlaceholder(value) {
  return PLACEHOLDERS.has(value.toLowerCase())
    || /^(?:replace-with-|your[-_]|<.*>|\$\{.*\}|process\.env\.)/i.test(value);
}

function findSecret(content) {
  let match;

  for (const expression of [DATABASE_URL, POSTGRES_CONNECTION]) {
    expression.lastIndex = 0;
    while ((match = expression.exec(content)) !== null) {
      const connectionString = expression === DATABASE_URL ? match[2] : match[0];
      const userInfo = URL_USERINFO.exec(connectionString);
      if (userInfo) {
        const [username, password] = userInfo[1].split(':', 2);
        if (!isPlaceholder(username) || (password && !isPlaceholder(password))) {
          return true;
        }
      }
    }
  }

  PASSWORD_ASSIGNMENT.lastIndex = 0;
  while ((match = PASSWORD_ASSIGNMENT.exec(content)) !== null) {
    if (!isPlaceholder(match[2] || match[3])) {
      return true;
    }
  }

  TOKEN_ASSIGNMENT.lastIndex = 0;
  while ((match = TOKEN_ASSIGNMENT.exec(content)) !== null) {
    if (!isPlaceholder(match[2] || match[3])) {
      return true;
    }
  }

  TOKEN_PREFIX.lastIndex = 0;
  return TOKEN_PREFIX.test(content);
}

function stagedFiles() {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const names = execFileSync(
    'git',
    ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'],
    { cwd: root, encoding: 'utf8' }
  ).split('\0').filter(Boolean);

  return { root, names };
}

function main() {
  let root;
  let names;
  try {
    ({ root, names } = stagedFiles());
  } catch {
    console.error('Secret check could not read staged files. Run it from inside a Git repository.');
    process.exitCode = 2;
    return;
  }

  const flagged = [];
  for (const name of names) {
    const normalizedName = name.replace(/\\/g, '/');
    if (IGNORED_PATH.test(normalizedName)) {
      continue;
    }

    let content;
    try {
      content = execFileSync('git', ['show', `:${name}`], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      console.error('Secret check could not read a staged file.');
      process.exitCode = 2;
      return;
    }

    if (findSecret(content)) {
      flagged.push(name);
    }
  }

  if (flagged.length) {
    console.error(`Potential secret detected in staged file(s): ${flagged.join(', ')}`);
    console.error('Remove the value or replace it with an environment variable or placeholder.');
    process.exitCode = 1;
    return;
  }

  console.log(`Secret check passed (${names.length} staged file(s) checked).`);
}

if (require.main === module) {
  main();
}

module.exports = { findSecret };
