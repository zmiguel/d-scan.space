/**
 * In-memory Postgres with every migration in ./drizzle applied, in the shape of
 * src/lib/database/client.js:
 *
 *   vi.mock('<path>/src/lib/database/client.js', async () =>
 *     (await import('<path>/helpers/pglite.js')).createTestClient()
 *   );
 */
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';

export async function createTestClient() {
	const client = new PGlite();
	// Same statements, same order as drizzle's migrator. Executed with the simple query
	// protocol because 0000 contains several statements without breakpoints, which
	// PGlite's extended protocol (used by drizzle-orm/pglite's migrator) rejects.
	const journal = JSON.parse(await readFile('./drizzle/meta/_journal.json', 'utf8'));
	for (const { tag } of journal.entries) {
		const migration = await readFile(`./drizzle/${tag}.sql`, 'utf8');
		for (const statement of migration.split('--> statement-breakpoint')) {
			if (statement.trim()) await client.exec(statement);
		}
	}
	return { db: drizzle(client), pool: null, closeDb: () => client.close() };
}

/** Empties the scan and pilot tables; leaves one alliance, its corporation and Doomheim. */
export async function resetData(db) {
	await db.execute(sql`
		TRUNCATE dev.scans, dev.scan_groups, characters, corporations, alliances, auth."user" CASCADE
	`);
	await db.execute(
		sql`INSERT INTO alliances (id, name, ticker) VALUES (99000001, 'Alliance', 'ALLY')`
	);
	await db.execute(sql`
		INSERT INTO corporations (id, name, ticker, alliance_id) VALUES
			(98000001, 'Corp', 'CORP', 99000001), (1000001, 'Doomheim', '666', NULL)
	`);
}
