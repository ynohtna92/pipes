import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const project = 'pipes-ui-test-' + randomBytes(5).toString('hex');

const env = {
  ...process.env,
  POSTGRES_DB: 'pipes_test',
  POSTGRES_PASSWORD: randomBytes(24).toString('hex'),
  SESSION_SECRET: randomBytes(32).toString('hex'),
  HTTP_PORT: '0',
  BIND_ADDRESS: '127.0.0.1',
  PUBLIC_ORIGIN: '',
  COOKIE_SECURE: 'false',
};

const run = (args: string[]) =>
  spawnSync('docker', ['compose', '--project-name', project, ...args], { env, stdio: 'inherit' })
    .status;

let code;
try {
  if (run(['up', '--build', '-d', '--wait'])) throw Error('Test stack failed');
  if (run(['exec', '-T', '-e', 'RUN_DB_TESTS=1', 'api', 'bun', 'test', 'tests/server']))
    throw Error('Backend tests failed');
  const port = spawnSync('docker', ['compose', '--project-name', project, 'port', 'api', '3000'], {
    env,
    encoding: 'utf8',
  })
    .stdout.trim()
    .split(':')
    .at(-1);
  code = spawnSync('node', ['--import', 'tsx', 'tests/browser/leaderboard.ts'], {
    env: {
      ...env,
      PIPES_TEST_URL: 'http://127.0.0.1:' + port,
      PIPES_API_URL: 'http://127.0.0.1:' + port,
    },
    stdio: 'inherit',
  }).status;
} finally {
  run(['down', '--volumes', '--remove-orphans']);
}
process.exit(code ?? 1);
