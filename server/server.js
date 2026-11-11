// Compatibility entry point for hosts configured to run `node server.js`
// (e.g. a Render start command set before the TypeScript migration).
// `npm start` runs server.ts through tsx directly; both work.
import { register } from 'tsx/esm/api';

register();
await import('./server.ts');
