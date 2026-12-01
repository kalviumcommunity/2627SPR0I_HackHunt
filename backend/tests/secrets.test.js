const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const checkerPath = path.join(__dirname, '..', 'scripts', 'check-secrets.js');

function runGit(directory, args) {
  execFileSync('git', ['-C', directory, ...args], { stdio: 'ignore' });
}

function createStagedRepo(files) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hackhunt-secret-check-'));
  runGit(directory, ['init', '-q']);
  runGit(directory, ['config', 'user.name', 'Secret Check Test']);
  runGit(directory, ['config', 'user.email', 'secret-check@example.test']);

  const checker = path.join(directory, 'backend', 'scripts', 'check-secrets.js');
  fs.mkdirSync(path.dirname(checker), { recursive: true });
  fs.copyFileSync(checkerPath, checker);
  runGit(directory, ['add', 'backend/scripts/check-secrets.js']);

  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(directory, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
    runGit(directory, ['add', file]);
  }

  return directory;
}

describe('staged secret check', () => {
  test.each([
    ['token-like value', `const API_KEY = 'TEST_API_KEY_1234567890abcdefghijklmnopqrstuvwxyz';\n`, 'TEST_API_KEY_1234567890abcdefghijklmnopqrstuvwxyz'],
    ['PostgreSQL connection string', `const DB = 'postgresql://practice:private-pass-123@db.example:5432/hackhunt';\n`, 'private-pass-123'],
    ['hardcoded password', `const password = 'UnlikelyPasswordValue123';\n`, 'UnlikelyPasswordValue123'],
    ['unquoted environment password', 'POSTGRES_PASSWORD=LongSecretValue2026\n', 'LongSecretValue2026'],
  ])('fails for an obvious %s without printing its value', (_description, content, secret) => {
    const directory = createStagedRepo({ 'src/config.js': content });

    try {
      const result = spawnSync(process.execPath, [checkerPath], {
        cwd: directory,
        encoding: 'utf8',
      });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Potential secret detected');
      expect(result.stderr).not.toContain(secret);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  test('passes for placeholders and documented/test fixture examples', () => {
    const directory = createStagedRepo({
      '.env.example': 'DATABASE_URL=postgresql://USER:replace-with-password@HOST:5432/DB_NAME\n',
      'docs/setup.md': 'Example password: "example-placeholder-value"\n',
      'src/config.js': 'const apiKey = process.env.API_KEY;\n',
    });

    try {
      const result = spawnSync(process.execPath, [checkerPath], {
        cwd: directory,
        encoding: 'utf8',
      });

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('Secret check passed');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
