// Deletes the local SQLite database so the next boot re-seeds cleanly.
import { rmSync } from 'node:fs';
import path from 'node:path';
const file = process.env.DATABASE_PATH || './data/faultline.db';
const resolved = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(resolved + suffix, { force: true });
console.log(`Removed ${resolved}. Start the app to re-seed the demo account.`);
