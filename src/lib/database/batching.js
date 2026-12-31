/**
 * Helpers for statements built from caller-sized lists.
 *
 * Postgres accepts at most 65,535 bind parameters per statement, and `IN (...)` lists and
 * multi-row INSERTs use one parameter per value, so large scans/ESI batches are split.
 */

/** Rows per multi-row INSERT (rows use up to ~6 parameters each). */
export const UPSERT_CHUNK_SIZE = 1000;
/** Values per `IN (...)` list. */
export const IN_LIST_CHUNK_SIZE = 5000;

/**
 * @template T
 * @param {T[]} items
 * @param {number} size
 * @returns {T[][]}
 */
export function chunk(items, size) {
	const chunks = [];
	for (let i = 0; i < items.length; i += size) {
		chunks.push(items.slice(i, i + size));
	}
	return chunks;
}

/**
 * Rows for a multi-row upsert: one per id (the last one wins), ordered by id.
 * `INSERT ... ON CONFLICT DO UPDATE` fails when the same id appears twice in one statement
 * ("cannot affect row a second time"), and concurrent upserts that lock shared rows in
 * different orders can deadlock.
 * @template {{ id: number }} T
 * @param {T[]} rows
 * @returns {T[]}
 */
export function toUpsertRows(rows) {
	const byId = new Map(rows.map((row) => [row.id, row]));
	return [...byId.values()].sort((a, b) => a.id - b.id);
}

/**
 * Runs `query` for each chunk of `values` sequentially and concatenates the results.
 * @template V, R
 * @param {V[]} values
 * @param {(chunk: V[]) => Promise<R[] | void>} query
 * @param {number} [size]
 * @returns {Promise<R[]>}
 */
export async function inChunks(values, query, size = IN_LIST_CHUNK_SIZE) {
	const results = [];
	for (const part of chunk(values, size)) {
		const rows = await query(part);
		if (rows) results.push(...rows);
	}
	return results;
}
