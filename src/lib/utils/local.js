/** Readers of a stored local scan. */

/** Alliances of the scan, without the group of pilots that have none. */
const listAlliances = (local) => (local?.alliances ?? []).filter((alliance) => alliance?.name);

/** Not `total_alliances`: older stored scans count "no alliance" as an alliance. */
export const countAlliances = (local) => listAlliances(local).length;

/** Alliances with the most pilots. @param {any} local @param {number} limit */
export const topAlliances = (local, limit) =>
	listAlliances(local)
		.sort((a, b) => (b.character_count ?? 0) - (a.character_count ?? 0))
		.slice(0, limit);
