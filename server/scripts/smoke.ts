// Boots the real server entry (server.ts) against an in-memory MongoDB and
// checks /api/health. Catches startup problems that unit tests (which import
// app.ts directly) can't: env handling, DB connect, cron registration, tsx.
//
//   npm run smoke
import { spawn } from 'node:child_process';
import { MongoMemoryServer } from 'mongodb-memory-server';

const PORT = 5055;

const main = async () => {
  const mongod = await MongoMemoryServer.create();
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(PORT),
      MONGO_URI: mongod.getUri(),
      JWT_SECRET: 'smoke-secret',
      KEEP_ALIVE: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));

  const stop = async (code: number) => {
    child.kill();
    await mongod.stop();
    process.exit(code);
  };

  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (child.exitCode !== null) break;
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/health`);
      if (res.ok && output.includes('Services & cron jobs initialized')) {
        console.log('✅ smoke: server booted, DB connected, health OK');
        return stop(0);
      }
    } catch {
      // not listening yet
    }
  }

  console.error('❌ smoke: server did not become healthy\n', output);
  return stop(1);
};

main();
