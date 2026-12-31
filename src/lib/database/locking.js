import { inArray } from 'drizzle-orm';
import { db } from './client.js';

/**
 * Subquery for `UPDATE ... WHERE id IN (...)` that locks the rows in id order, as the upserts
 * do (see toUpsertRows), so statements that share rows cannot deadlock. A plain id list locks
 * them in whatever order the query plan finds them.
 *
 * `no key update` is the lock the UPDATE takes anyway; `update` would also block inserts that
 * reference the rows.
 * @param {any} table characters | corporations | alliances
 * @param {number[]} ids
 */
export function lockedInIdOrder(table, ids) {
	return db
		.select({ id: table.id })
		.from(table)
		.where(inArray(table.id, ids))
		.orderBy(table.id)
		.for('no key update');
}
