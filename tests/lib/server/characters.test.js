/**
 * Pilot resolution with real database modules (PGlite). Only ESI is faked.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../../src/lib/database/client.js', async () =>
	(await import('../../helpers/pglite.js')).createTestClient()
);
vi.mock('../../../src/lib/server/wrappers.js', () => ({ fetchGET: vi.fn(), fetchPOST: vi.fn() }));

import { closeDb, db } from '../../../src/lib/database/client.js';
import { fetchGET, fetchPOST } from '../../../src/lib/server/wrappers.js';
import { refreshCharacters, resolveCharacters } from '../../../src/lib/server/characters.js';
import { claimCharactersForRefresh } from '../../../src/lib/database/characters.js';
import { _clearUnresolvableNames } from '../../../src/lib/server/unresolved-names.js';
import {
	AFFILIATION_URL,
	DETAILS_EXPIRE,
	DOOMHEIM,
	IDS_URL,
	fakeEsi,
	getIds,
	json,
	postBodies
} from '../../helpers/esi.js';
import { resetData } from '../../helpers/pglite.js';

const CORP = 98000001;
const ALLIANCE = 99000001;
const esi = (data) => fakeEsi({ fetchGET, fetchPOST }, data);
const query = async (statement) => (await db.execute(statement)).rows;
const pilots = () =>
	query(sql`SELECT id, corporation_id, alliance_id, deleted_at IS NOT NULL AS deleted
		FROM characters ORDER BY id`);

/** Stores pilots of CORP / ALLIANCE last refreshed two days ago. */
async function storeStale(ids, { cached = false } = {}) {
	for (const id of ids) {
		await db.execute(sql`
			INSERT INTO characters (id, name, corporation_id, alliance_id, updated_at, last_seen, esi_cache_expires)
			VALUES (${id}, ${`Pilot ${id}`}, ${CORP}, ${ALLIANCE}, now() - interval '2 days', now(),
				${cached ? DETAILS_EXPIRE : null})
		`);
	}
}

beforeEach(async () => {
	vi.resetAllMocks();
	_clearUnresolvableNames();
	await resetData(db);
});
afterAll(() => closeDb());

describe('resolveCharacters', () => {
	describe('names that are not stored yet', () => {
		it('stores details from GET and the affiliation from /characters/affiliation', async () => {
			esi({
				characters: {
					1: { name: 'Char One', corporation_id: CORP, alliance_id: ALLIANCE },
					2: { name: 'Char Two', corporation_id: 20 }
				}
			});

			const resolved = await resolveCharacters(['cHaR oNe', 'Char Two']);

			expect(resolved).toEqual([
				expect.objectContaining({
					id: 1,
					name: 'Char One',
					sec_status: 1.5,
					corporation_ticker: 'CORP',
					alliance_ticker: 'ALLY',
					esi_cache_expires: new Date(DETAILS_EXPIRE)
				}),
				expect.objectContaining({ id: 2, corporation_ticker: 'C20', alliance_id: null })
			]);
		});

		it('resolves names in batches of 500 and affiliations in batches of 1000', async () => {
			const names = Array.from({ length: 1200 }, (_, i) => `Pilot ${i + 1}`);
			esi({
				characters: Object.fromEntries(
					names.map((name, i) => [i + 1, { name, corporation_id: CORP, alliance_id: ALLIANCE }])
				)
			});

			expect(await resolveCharacters(names)).toHaveLength(1200);

			expect(postBodies(fetchPOST, IDS_URL).map((b) => b.length)).toEqual([500, 500, 200]);
			expect(postBodies(fetchPOST, AFFILIATION_URL).map((b) => b.length)).toEqual([1000, 200]);
		});

		it('asks ESI about unknown names only once, regardless of case', async () => {
			esi({});

			expect(await resolveCharacters(['Ghost', 'Nobody'])).toEqual([]);
			await resolveCharacters(['ghost', 'NOBODY']);

			expect(postBodies(fetchPOST, IDS_URL)).toEqual([['Ghost', 'Nobody']]);
		});

		it('keeps successful batches and retries the names of a failed one next time', async () => {
			const names = Array.from({ length: 501 }, (_, i) => `Pilot ${i + 1}`);
			esi({
				characters: Object.fromEntries(
					names.map((name, i) => [i + 1, { name, corporation_id: CORP, alliance_id: ALLIANCE }])
				)
			});
			const answer = fetchPOST.getMockImplementation();
			fetchPOST.mockImplementation(async (url, body) =>
				url === IDS_URL && body.length === 1 ? json({}, 503) : answer(url, body)
			);

			expect(await resolveCharacters(names)).toHaveLength(500);

			fetchPOST.mockImplementation(answer);
			expect(await resolveCharacters(names)).toHaveLength(501);
		});
	});

	it('returns a stale pilot as stored when ESI does not answer', async () => {
		await storeStale([1]);
		fetchPOST.mockResolvedValue(null);

		const [pilot] = await resolveCharacters(['Pilot 1']);

		expect(pilot).toMatchObject({ id: 1, corporation_ticker: 'CORP' });
	});
});

describe('refreshCharacters', () => {
	const refreshDue = async () =>
		(await refreshCharacters(await claimCharactersForRefresh(100))).map((c) => c.id).sort();

	it('refetches details only when their ESI cache expired', async () => {
		await storeStale([1]);
		await storeStale([2], { cached: true });
		const pilot = (id) => ({ name: `Pilot ${id}`, corporation_id: 20 });
		esi({ characters: { 1: pilot(1), 2: pilot(2) } });

		expect(await refreshDue()).toEqual([1, 2]);

		expect(getIds(fetchGET, 'characters')).toEqual([1]);
		expect(await pilots()).toEqual([
			{ id: 1, corporation_id: 20, alliance_id: null, deleted: false },
			{ id: 2, corporation_id: 20, alliance_id: null, deleted: false }
		]);
	});

	it.each([
		['expired', false],
		['cached', true]
	])('biomasses %s Doomheim pilots without requesting details', async (_label, cached) => {
		await storeStale([1], { cached });
		esi({ characters: { 1: { name: 'Pilot 1', corporation_id: DOOMHEIM } } });

		expect(await refreshDue()).toEqual([]);

		expect(getIds(fetchGET, 'characters')).toEqual([]);
		expect((await pilots())[0]).toMatchObject({ corporation_id: DOOMHEIM, deleted: true });
	});

	it('biomasses a pilot whose details answer 404, but not one ESI failed to answer for', async () => {
		await storeStale([1, 2]);
		const pilot = (id) => ({
			name: `Pilot ${id}`,
			corporation_id: CORP,
			alliance_id: ALLIANCE
		});
		esi({ characters: { 1: pilot(1), 2: pilot(2) }, deleted: [1], failing: [2] });

		expect(await refreshDue()).toEqual([]);

		expect((await pilots()).map((p) => p.deleted)).toEqual([true, false]);
	});

	it('skips only pilots whose corporation or alliance could not be fetched', async () => {
		await storeStale([1, 2, 3, 4]);
		esi({
			characters: {
				1: { name: 'Fine', corporation_id: CORP, alliance_id: ALLIANCE },
				2: { name: 'Corp missing', corporation_id: 20 },
				3: { name: 'Alliance missing', corporation_id: 30, alliance_id: 200 }
				// 4: not in the affiliation response
			},
			failing: [20, 200]
		});

		expect(await refreshDue()).toEqual([1]);

		expect((await pilots()).every((p) => p.corporation_id === CORP)).toBe(true);
	});

	describe('corporation alliance changes', () => {
		const NEW_ALLIANCE = 99000002;
		const member = (alliance_id) => ({ name: 'Member', corporation_id: CORP, alliance_id });
		const corporation = async () =>
			(await query(sql`SELECT alliance_id FROM corporations WHERE id = ${CORP}`))[0].alliance_id;
		const storeFreshMember = () =>
			db.execute(sql`
				INSERT INTO characters (id, name, corporation_id, alliance_id)
				VALUES (9, 'Not refreshed', ${CORP}, ${ALLIANCE})
			`);

		it('moves a fresh corporation and its other members when refreshed members agree', async () => {
			await storeStale([1, 2]);
			await storeFreshMember();
			esi({ characters: { 1: member(NEW_ALLIANCE), 2: member(NEW_ALLIANCE) } });

			await refreshDue();

			expect(await corporation()).toBe(NEW_ALLIANCE);
			expect((await pilots()).map((p) => p.alliance_id)).toEqual(Array(3).fill(NEW_ALLIANCE));
		});

		it('clears the alliance when members report none', async () => {
			await storeStale([1]);
			await storeFreshMember();
			esi({ characters: { 1: member(null) } });

			await refreshDue();

			expect(await corporation()).toBeNull();
			expect((await pilots()).map((p) => p.alliance_id)).toEqual([null, null]);
		});

		it('leaves the corporation alone when members disagree, even if one value repeats', async () => {
			await storeStale([1, 2, 3]);
			await storeFreshMember();
			esi({
				characters: { 1: member(NEW_ALLIANCE), 2: member(99000003), 3: member(NEW_ALLIANCE) }
			});

			await refreshDue();

			expect(await corporation()).toBe(ALLIANCE);
			expect((await pilots()).at(-1).alliance_id).toBe(ALLIANCE);
		});

		it('does not clear members when the new alliance cannot be fetched', async () => {
			await db.execute(sql`UPDATE corporations SET updated_at = now() - interval '2 days'`);
			await storeStale([1]);
			await storeFreshMember();
			esi({
				characters: { 1: member(200) },
				corporations: { [CORP]: { alliance_id: 200 } },
				failing: [200]
			});

			expect(await refreshDue()).toEqual([]);

			expect((await pilots()).map((p) => p.alliance_id)).toEqual([ALLIANCE, ALLIANCE]);
		});
	});
});
