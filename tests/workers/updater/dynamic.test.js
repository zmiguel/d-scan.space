/**
 * One updater run with real database modules (PGlite). Only ESI is faked.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../../src/lib/database/client.js', async () =>
	(await import('../../helpers/pglite.js')).createTestClient()
);
vi.mock('../../../src/lib/server/wrappers.js', () => ({ fetchGET: vi.fn(), fetchPOST: vi.fn() }));

import { closeDb, db } from '../../../src/lib/database/client.js';
import { fetchGET, fetchPOST } from '../../../src/lib/server/wrappers.js';
import { updateDynamicData } from '../../../workers/updater/src/services/dynamic.js';
import { fakeEsi, json } from '../../helpers/esi.js';
import { resetData } from '../../helpers/pglite.js';

const state = async () =>
	(
		await db.execute(sql`
			SELECT 'alliance' AS kind, id, NULL::bigint AS alliance_id, name, updated_at > now() - interval '1 hour' AS fresh FROM alliances
			UNION ALL SELECT 'corp', id, alliance_id, name, updated_at > now() - interval '1 hour' FROM corporations WHERE id = 98000001
			UNION ALL SELECT 'pilot', id, alliance_id, name, updated_at > now() - interval '1 hour' FROM characters
			ORDER BY kind, id
		`)
	).rows;

beforeEach(async () => {
	vi.resetAllMocks();
	await resetData(db);
	await db.execute(sql`
		UPDATE corporations SET updated_at = now() - interval '2 days', last_seen = now() WHERE id = 98000001
	`);
	await db.execute(
		sql`UPDATE alliances SET updated_at = now() - interval '2 days', last_seen = now()`
	);
	await db.execute(sql`
		INSERT INTO characters (id, name, corporation_id, alliance_id, updated_at, last_seen)
		VALUES (1, 'Not due', 98000001, 99000001, now() - interval '2 hours', now())
	`);
});
afterAll(() => closeDb());

describe('updateDynamicData', () => {
	it('refreshes due rows and moves members of a corporation that changed alliance', async () => {
		fakeEsi({ fetchGET, fetchPOST }, { corporations: { 98000001: { alliance_id: 99000002 } } });

		expect(await updateDynamicData()).toBe(true);

		expect(await state()).toEqual([
			{ kind: 'alliance', id: 99000001, alliance_id: null, name: 'Alliance 99000001', fresh: true },
			{ kind: 'alliance', id: 99000002, alliance_id: null, name: 'Alliance 99000002', fresh: true },
			{ kind: 'corp', id: 98000001, alliance_id: 99000002, name: 'Corp 98000001', fresh: true },
			// its own refresh stays due
			{ kind: 'pilot', id: 1, alliance_id: 99000002, name: 'Not due', fresh: false }
		]);
	});

	it('keeps members in place when the new alliance cannot be fetched', async () => {
		fakeEsi(
			{ fetchGET, fetchPOST },
			{ corporations: { 98000001: { alliance_id: 200 } }, failing: [200] }
		);

		await updateDynamicData();

		expect((await state()).find((r) => r.kind === 'pilot').alliance_id).toBe(99000001);
	});

	it('does nothing while Tranquility is unavailable', async () => {
		fetchGET.mockResolvedValue(json({ players: 20_000, vip: true }));

		expect(await updateDynamicData()).toBe(false);

		expect(fetchGET).toHaveBeenCalledTimes(1);
	});
});
