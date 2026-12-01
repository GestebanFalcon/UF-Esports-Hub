import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

const source = fileURLToPath(new URL('../../drizzle', import.meta.url));

// Use the real migrator and journal so the next run resumes from the tested release.
export async function migrateThrough(db: PgliteDatabase, lastIndex: number) {
  const folder = await mkdtemp(path.join(tmpdir(), 'uf-esports-migrations-'));
  try {
    const journal = JSON.parse(await readFile(path.join(source, 'meta/_journal.json'), 'utf8'));
    const entries = journal.entries.filter((entry: { idx: number }) => entry.idx <= lastIndex);
    await mkdir(path.join(folder, 'meta'));
    await writeFile(path.join(folder, 'meta/_journal.json'), JSON.stringify({ ...journal, entries }));
    for (const { tag } of entries) {
      await copyFile(path.join(source, tag + '.sql'), path.join(folder, tag + '.sql'));
    }
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
