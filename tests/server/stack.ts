// Isolated integration stack. Only its uniquely named test volume is removed.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const project = 'pipes-test-' + randomBytes(5).toString('hex');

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

const run = (args: string[]) => {
  const child = spawnSync('docker', ['compose', '--project-name', project, ...args], {
    env,
    stdio: 'inherit',
  });
  return child.status ?? 1;
};

let code = 1;
try {
  if (run(['up', '--build', '-d', '--wait'])) throw Error('Test stack did not become healthy');
  code = run(['exec', '-T', '-e', 'RUN_DB_TESTS=1', 'api', 'bun', 'test', 'tests/server']);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Test stack failed');
} finally {
  run(['down', '--volumes', '--remove-orphans']);
}
process.exit(code);
