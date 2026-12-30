// The demo account and sample topologies seed automatically on first boot
// (SEED_DEMO=1). This script just verifies the database file location.
import { existsSync } from 'node:fs';
import path from 'node:path';
const file = process.env.DATABASE_PATH || './data/faultline.db';
const resolved = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
console.log(existsSync(resolved)
  ? `Database present at ${resolved}. Demo: demo@faultline.dev / faultline-demo`
  : `No database yet at ${resolved}. Run "npm run dev" or "npm start" and it will be created and seeded.`);
