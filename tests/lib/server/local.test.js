/**
 * Local scans from names to the stored-scan tree, with real database modules (PGlite).
 * Only ESI is faked.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../../src/lib/database/client.js', async () =>
	(await import('../../helpers/pglite.js')).createTestClient()
);
vi.mock('../../../src/lib/server/wrappers.js', () => ({ fetchGET: vi.fn(), fetchPOST: vi.fn() }));

import { closeDb, db } from '../../../src/lib/database/client.js';
import { fetchGET, fetchPOST } from '../../../src/lib/server/wrappers.js';
import { createNewLocalScan } from '../../../src/lib/server/local.js';
import { _clearUnresolvableNames } from '../../../src/lib/server/unresolved-names.js';
import { fakeEsi, getIds } from '../../helpers/esi.js';
import { resetData } from '../../helpers/pglite.js';

/** Corporation and alliance ticker of every pilot in the scan, by name. */
const affiliations = (scan) =>
	Object.fromEntries(
		scan.alliances.flatMap((alliance) =>
			alliance.corporations.flatMap((corp) =>
				corp.characters.map((pilot) => [pilot.name, [corp.ticker, alliance.ticker]])
			)
		)
	);

beforeEach(async () => {
	vi.resetAllMocks();
	_clearUnresolvableNames();
	await resetData(db);
});
afterEach(() => vi.useRealTimers());
afterAll(() => closeDb());

describe('createNewLocalScan', () => {
	it('groups pilots by alliance and corporation, biggest first, pilots by name', async () => {
		fakeEsi(
			{ fetchGET, fetchPOST },
			{
				characters: {
					1: { name: 'Zed', corporation_id: 98000001, alliance_id: 99000001 },
					2: { name: 'Abe', corporation_id: 98000001, alliance_id: 99000001 },
					3: { name: 'Solo', corporation_id: 20, alliance_id: 99000001 },
					4: { name: 'Loner', corporation_id: 30 }
				},
				corporations: { 20: { alliance_id: 99000001 } }
			}
		);

		const scan = await createNewLocalScan(['Zed', 'Abe', 'Solo', 'Loner', 'Nobody']);

		expect(scan.alliances.map((a) => [a.ticker, a.corporation_count, a.character_count])).toEqual([
			['ALLY', 2, 3],
			[null, 1, 1]
		]);
		expect(scan.alliances[0].corporations.map((c) => [c.ticker, c.character_count])).toEqual([
			['CORP', 2],
			['C20', 1]
		]);
		expect(scan.alliances[0].corporations[0].characters).toEqual([
			{ id: 2, name: 'Abe', sec_status: 1.5 },
			{ id: 1, name: 'Zed', sec_status: 1.5 }
		]);
		expect(scan).toMatchObject({ total_corporations: 3, total_pilots: 4 });
	});

	it('does not count pilots without an alliance as an alliance', async () => {
		fakeEsi(
			{ fetchGET, fetchPOST },
			{
				characters: {
					1: { name: 'Member', corporation_id: 98000001, alliance_id: 99000001 },
					2: { name: 'Loner', corporation_id: 30 }
				}
			}
		);

		const scan = await createNewLocalScan(['Member', 'Loner']);

		expect(scan.alliances).toHaveLength(2);
		expect(scan.total_alliances).toBe(1);
	});

	it('treats differently cased names as one pilot and does not refetch fresh pilots', async () => {
		await db.execute(sql`
			INSERT INTO characters (id, name, corporation_id, alliance_id) VALUES (7, 'Bob', 98000001, 99000001)
		`);

		const scan = await createNewLocalScan(['bob', 'Bob']);

		expect(affiliations(scan)).toEqual({ Bob: ['CORP', 'ALLY'] });
		expect(fetchPOST).not.toHaveBeenCalled();
		expect(fetchGET).not.toHaveBeenCalled();
	});

	it('marks pilots, corporations and alliances as seen', async () => {
		await db.execute(sql`UPDATE corporations SET last_seen = now() - interval '9 days'`);
		await db.execute(sql`UPDATE alliances SET last_seen = now() - interval '9 days'`);
		await db.execute(sql`
			INSERT INTO characters (id, name, corporation_id, alliance_id, last_seen)
			VALUES (7, 'Bob', 98000001, 99000001, now() - interval '9 days')
		`);

		await createNewLocalScan(['Bob']);

		const { rows } = await db.execute(sql`
			SELECT 'pilot' AS kind FROM characters WHERE last_seen > now() - interval '1 minute'
			UNION ALL SELECT 'corp' FROM corporations WHERE last_seen > now() - interval '1 minute'
			UNION ALL SELECT 'alliance' FROM alliances WHERE last_seen > now() - interval '1 minute'
		`);
		expect(rows.map((r) => r.kind)).toEqual(['pilot', 'corp', 'alliance']);
	});

	it('keeps a stale pilot whose ESI cache expires in the current second', async () => {
		const now = new Date('2026-06-01T12:00:00Z');
		vi.useFakeTimers({ now, toFake: ['Date'] });
		await db.execute(sql`
			INSERT INTO characters (id, name, corporation_id, alliance_id, updated_at, esi_cache_expires)
			VALUES (7, 'Edge', 98000001, 99000001, ${new Date('2026-05-30T12:00:00Z').toISOString()}, ${now.toISOString()})
		`);
		fakeEsi(
			{ fetchGET, fetchPOST },
			{ characters: { 7: { name: 'Edge', corporation_id: 98000001, alliance_id: 99000001 } } }
		);

		expect((await createNewLocalScan(['Edge'])).total_pilots).toBe(1);
	});

	it('moves every member when a refreshed corporation changed alliance', async () => {
		await db.execute(sql`UPDATE corporations SET updated_at = now() - interval '2 days'`);
		await db.execute(sql`
			INSERT INTO characters (id, name, corporation_id, alliance_id, updated_at) VALUES
				(1, 'Stale', 98000001, 99000001, now() - interval '2 days'),
				(2, 'Fresh', 98000001, 99000001, now()),
				(3, 'Elsewhere', 98000001, 99000001, now())
		`);
		fakeEsi(
			{ fetchGET, fetchPOST },
			{
				characters: { 1: { name: 'Stale', corporation_id: 98000001, alliance_id: 99000002 } },
				corporations: { 98000001: { alliance_id: 99000002 } }
			}
		);

		const scan = await createNewLocalScan(['Stale', 'Fresh']);

		expect(affiliations(scan)).toEqual({
			Stale: ['C98000001', 'A99000002'],
			Fresh: ['C98000001', 'A99000002']
		});
		const { rows } = await db.execute(sql`SELECT alliance_id FROM characters WHERE id = 3`);
		expect(rows).toEqual([{ alliance_id: 99000002 }]);
	});

	it('requests a corporation once when new, stale and cached pilots share it', async () => {
		await db.execute(sql`UPDATE corporations SET updated_at = now() - interval '2 days'`);
		await db.execute(sql`
			INSERT INTO characters (id, name, corporation_id, alliance_id, updated_at, esi_cache_expires) VALUES
				(1, 'Expired', 98000001, 99000001, now() - interval '2 days', NULL),
				(2, 'Cached', 98000001, 99000001, now() - interval '2 days', now() + interval '1 day')
		`);
		const pilot = (name) => ({ name, corporation_id: 98000001, alliance_id: 99000001 });
		fakeEsi(
			{ fetchGET, fetchPOST },
			{
				characters: { 1: pilot('Expired'), 2: pilot('Cached'), 3: pilot('New') },
				corporations: { 98000001: { alliance_id: 99000001 } }
			}
		);

		const scan = await createNewLocalScan(['Expired', 'Cached', 'New']);

		expect(scan.total_pilots).toBe(3);
		expect(getIds(fetchGET, 'corporations')).toEqual([98000001]);
	});
});
