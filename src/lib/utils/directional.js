export const SHIP_CATEGORY_ID = 6;

export function listGroups(section) {
	return Array.isArray(section?.objects) ? section.objects : [];
}

export function getNodeCount(node) {
	return typeof node?.count === 'number'
		? node.count
		: typeof node?.total_objects === 'number'
			? node.total_objects
			: 0;
}

export function sortByTotal(list) {
	return [...list].sort((a, b) => {
		const countDiff = getNodeCount(b) - getNodeCount(a);
		if (countDiff !== 0) return countDiff;
		return (a?.name ?? '').localeCompare(b?.name ?? '');
	});
}

export function sortCategories(list) {
	const sorted = [...list].sort((a, b) => {
		const countDiff = getNodeCount(b) - getNodeCount(a);
		if (countDiff !== 0) return countDiff;
		return (a?.name ?? '').localeCompare(b?.name ?? '');
	});

	const ships = sorted.filter((category) => Number(category?.id) === SHIP_CATEGORY_ID);
	const others = sorted.filter((category) => Number(category?.id) !== SHIP_CATEGORY_ID);

	return [...ships, ...others];
}

/**
 * Leaves (types) of one grid side with their group and category. The parent of a leaf is
 * its group and the outermost node its category, whatever the depth in between.
 */
function listLeaves(section) {
	const leaves = [];
	const visit = (node, category, group) => {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node.objects) && node.objects.length > 0) {
			node.objects.forEach((child) => visit(child, category ?? node, node));
			return;
		}
		const count = getNodeCount(node);
		if (count > 0) leaves.push({ node, category, group, count });
	};
	listGroups(section).forEach((node) => visit(node, null, null));
	return leaves;
}

export function collectAllLeaves(section) {
	return listLeaves(section).map(({ node, category, group, count }) => ({
		id: node.id,
		name: node.name,
		count,
		category: category?.name ?? null,
		group: group?.name ?? null
	}));
}

/**
 * @typedef {{ id: number, name: string, groupId: number | null, group: string | null,
 *   categoryId: number, category: string | null, on: number, off: number, total: number }} TypeStat
 */

/**
 * On/off-grid count per object type of a stored d-scan. Everything else that is counted
 * in a d-scan is derived from this.
 * @param {any} onGrid d-scan `on_grid` section
 * @param {any} offGrid d-scan `off_grid` section
 * @returns {TypeStat[]}
 */
export function buildTypeStats(onGrid, offGrid) {
	const types = new Map();
	const add = (section, side) => {
		for (const { node, category, group, count } of listLeaves(section)) {
			const entry = types.get(node.id) ?? {
				id: node.id,
				name: node.name,
				groupId: group?.id ?? null,
				group: group?.name ?? null,
				categoryId: Number(category?.id),
				category: category?.name ?? null,
				on: 0,
				off: 0,
				total: 0
			};
			entry[side] += count;
			entry.total += count;
			types.set(node.id, entry);
		}
	};
	add(onGrid, 'on');
	add(offGrid, 'off');
	return [...types.values()];
}

/** On/off-grid count per group, ships first, then by total. */
export function buildGroupStats(onGrid, offGrid) {
	const groups = new Map();
	for (const type of buildTypeStats(onGrid, offGrid)) {
		if (!type.groupId) continue;
		const entry = groups.get(type.groupId) ?? {
			id: type.groupId,
			name: type.group,
			categoryId: type.categoryId,
			on: 0,
			off: 0,
			total: 0
		};
		entry.on += type.on;
		entry.off += type.off;
		entry.total += type.total;
		groups.set(type.groupId, entry);
	}

	const isShip = (group) => group.categoryId === SHIP_CATEGORY_ID;
	return [...groups.values()].sort(
		(a, b) =>
			Number(isShip(b)) - Number(isShip(a)) || b.total - a.total || a.name.localeCompare(b.name)
	);
}
