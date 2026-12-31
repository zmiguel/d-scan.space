/**
 * Submitting a scan through the form actions, from pasted text to stored rows. Real
 * database modules (PGlite); only ESI is faked.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../src/lib/database/client.js', async () =>
	(await import('../helpers/pglite.js')).createTestClient()
);
vi.mock('../../src/lib/server/wrappers.js', () => ({ fetchGET: vi.fn(), fetchPOST: vi.fn() }));

import { closeDb, db } from '../../src/lib/database/client.js';
import { fetchGET, fetchPOST } from '../../src/lib/server/wrappers.js';
import { LOCAL_SCAN_MAX_LINES } from '../../src/lib/server/constants.js';
import { scansProcessedCounter } from '../../src/lib/server/metrics.js';
import { _clearUnresolvableNames } from '../../src/lib/server/unresolved-names.js';
import { actions, load } from '../../src/routes/scan/+page.server.js';
import { fakeEsi } from '../helpers/esi.js';
import { resetData } from '../helpers/pglite.js';

const LOCAL = 'Pilot One\r\nPilot Two';
const JITA = '45041\tJita - Star\tSun G5\t5 AU\n587\tMy ship\tRifter\t10 km';
const AMARR = '45041\tAmarr - Star\tSun G5\t5 AU';
const NO_SYSTEM = '587\tMy ship\tRifter\t10 km';

const owner = { user: { id: 'user-1', name: 'Account' }, eve: { characterName: 'Main Pilot' } };
const other = { user: { id: 'user-2', name: 'Other' } };

/** Runs an action and returns what it threw (redirect/error) or returned (fail). */
async function submit(action, fields, session = null) {
	const formData = new FormData();
	for (const [key, value] of Object.entries(fields)) formData.set(key, value);
	const event = {
		request: new Request('http://localhost/scan', { method: 'POST', body: formData }),
		locals: { auth: async () => session }
	};
	try {
		return await actions[action](event);
	} catch (thrown) {
		return thrown;
	}
}

const scans = async () =>
	(
		await db.execute(sql`
			SELECT s.id, s.group_id, s.scan_type, s.data, s.raw_data, s.created_by,
				g.public, g.system, g.created_by AS group_owner
			FROM dev.scans s JOIN dev.scan_groups g ON g.id = s.group_id
			ORDER BY s.created_at, s.id
		`)
	).rows;

/** Scans counted in `scans_processed_total` (without a meter all counters share one object). */
const counted = () => scansProcessedCounter.add.mock.calls.filter(([, labels]) => 'type' in labels);

async function insertGroup(id, { system = null, createdBy = null, isPublic = false } = {}) {
	await db.execute(sql`
		INSERT INTO dev.scan_groups (id, public, system, created_by)
		VALUES (${id}, ${isPublic}, ${system && JSON.stringify(system)}, ${createdBy})
	`);
}

beforeAll(async () => {
	await db.execute(sql`INSERT INTO inv_categories (id, name) VALUES (2, 'Celestial'), (6, 'Ship')`);
	await db.execute(
		sql`INSERT INTO inv_groups (id, name, category_id) VALUES (6, 'Sun', 2), (25, 'Frigate', 6)`
	);
	await db.execute(
		sql`INSERT INTO inv_types (id, name, group_id) VALUES (45041, 'Sun G5', 6), (587, 'Rifter', 25)`
	);
	await db.execute(sql`
		INSERT INTO systems (id, name, constellation, region, sec_status) VALUES
			(30000142, 'Jita', 'Kimotoro', 'The Forge', 0.9459),
			(30002187, 'Amarr', 'Throne Worlds', 'Domain', 1)
	`);
});

beforeEach(async () => {
	vi.resetAllMocks();
	vi.spyOn(scansProcessedCounter, 'add');
	_clearUnresolvableNames();
	await resetData(db);
	await db.execute(sql`INSERT INTO auth."user" (id, name) VALUES ('user-1', 'A'), ('user-2', 'B')`);
	const pilot = (name) => ({ name, corporation_id: 98000001, alliance_id: 99000001 });
	fakeEsi(
		{ fetchGET, fetchPOST },
		{ characters: { 1: pilot('Pilot One'), 2: pilot('Pilot Two') } }
	);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => closeDb());

it('sends plain visits to the paste form', () => {
	const visit = (method) => () =>
		load({ request: new Request('http://localhost/scan', { method }) });

	expect(visit('GET')).toThrow(expect.objectContaining({ status: 301, location: '/' }));
	expect(visit('POST')).toThrow(expect.objectContaining({ status: 303, location: '/' }));
});

describe('create', () => {
	it('stores a public local scan of the logged-in user and redirects to it', async () => {
		const result = await submit('create', { scan_content: LOCAL, is_public: 'on' }, owner);

		const [scan] = await scans();
		expect(scan).toMatchObject({
			scan_type: 'local',
			raw_data: LOCAL,
			created_by: 'user-1',
			group_owner: 'user-1',
			public: true,
			system: null
		});
		expect(scan.data).toMatchObject({ total_pilots: 2, total_corporations: 1, total_alliances: 1 });
		expect(result).toMatchObject({ status: 303, location: `/scan/${scan.group_id}/${scan.id}` });
		expect(counted()).toEqual([[1, { type: 'local', public: 'true' }]]);
	});

	it('stores an anonymous private d-scan with the system it was taken in', async () => {
		await submit('create', { scan_content: JITA });

		const [scan] = await scans();
		expect(scan).toMatchObject({
			scan_type: 'directional',
			created_by: null,
			group_owner: null,
			public: false,
			system: { id: 30000142, name: 'Jita', region: 'The Forge', security: 0.9459 }
		});
		expect(scan.data.on_grid.total_objects).toBe(1);
		expect(scan.data.off_grid.total_objects).toBe(1);
		expect(counted()).toEqual([[1, { type: 'directional', public: 'false' }]]);
	});

	describe('rejects a paste without storing it', () => {
		const lines = (count) => Array.from({ length: count }, (_, i) => `Name ${i}`).join('\n');

		it.each([
			['no content field', {}, 400, /No scan content/],
			['a file instead of text', { scan_content: new Blob(['Pilot One']) }, 400, /No scan content/],
			['only invisible characters', { scan_content: ' \n\u200B\uFEFF\n' }, 400, /No scan content/],
			['an unsupported scan type', { scan_content: 'ABC-123\ta\tb\tc\td\te' }, 422, /probe/],
			['unknown pilots only', { scan_content: 'Nobody Here' }, 418, /none of the names/],
			[
				'more names than allowed',
				{ scan_content: lines(LOCAL_SCAN_MAX_LINES + 1) },
				413,
				/12,001 names; the maximum is 12,000/
			]
		])('%s', async (_label, fields, status, message) => {
			expect(await submit('create', fields)).toEqual(
				expect.objectContaining({
					status,
					data: { message: expect.stringMatching(message), failedLines: [], failedLineCount: 0 }
				})
			);
			expect(await scans()).toEqual([]);
			expect(counted()).toEqual([]);
		});

		it('mixed content, naming the offending lines', async () => {
			const result = await submit('create', { scan_content: `${NO_SYSTEM}\ngarbage\n${AMARR}` });

			expect(result).toMatchObject({
				status: 400,
				data: { failedLines: [{ line_number: 2, line: 'garbage' }], failedLineCount: 1 }
			});
			expect(result.data.message).toContain('1 of 3 lines do not look like a directional scan');
		});
	});

	it('accepts a local scan of exactly the maximum size, not counting blank lines', async () => {
		const names = Array.from({ length: LOCAL_SCAN_MAX_LINES }, (_, i) => `Name ${i}`);

		const result = await submit('create', { scan_content: `${names.join('\n')}\n\n \n` });

		expect(result.status).toBe(418); // past the size check: none of the names exist
	});

	it('does not limit the number of d-scan lines', async () => {
		const paste = Array(LOCAL_SCAN_MAX_LINES + 1)
			.fill(NO_SYSTEM)
			.join('\n');

		expect(await submit('create', { scan_content: paste })).toMatchObject({ status: 303 });
	});

	it('answers 500 when the scan cannot be stored and does not count it', async () => {
		vi.spyOn(db, 'transaction').mockRejectedValueOnce(new Error('db down'));

		expect(await submit('create', { scan_content: NO_SYSTEM })).toMatchObject({
			status: 500,
			body: { message: 'Failed to store scan data' }
		});
		expect(counted()).toEqual([]);
	});

	it('does not turn unexpected errors into a rejection', async () => {
		fetchPOST.mockRejectedValue(new Error('ESI exploded'));

		expect(await submit('create', { scan_content: LOCAL })).toEqual(new Error('ESI exploded'));
	});
});

describe('update', () => {
	describe('checks the group before any ESI work', () => {
		it.each([
			['a missing group', {}, null, 400, 'No scan group provided'],
			['an empty group', { scan_group: '' }, null, 400, 'No scan group provided'],
			['an unknown group', { scan_group: 'missing' }, null, 404, 'Scan group not found'],
			["a visitor on someone's group", { scan_group: 'owned' }, null, 403, 'Forbidden'],
			["another user on someone's group", { scan_group: 'owned' }, other, 403, 'Forbidden']
		])('refuses %s', async (_label, fields, session, status, message) => {
			await insertGroup('owned', { createdBy: 'user-1' });

			const result = await submit('update', { scan_content: LOCAL, ...fields }, session);

			expect(result).toMatchObject({ status, body: { message } });
			expect(fetchPOST).not.toHaveBeenCalled();
			expect(await scans()).toEqual([]);
		});
	});

	it.each([
		['the owner to their group', 'user-1', owner],
		['anyone to a group created while logged out', null, other]
	])('appends a scan of %s', async (_label, createdBy, session) => {
		await insertGroup('group', { createdBy, isPublic: true });

		const result = await submit('update', { scan_content: LOCAL, scan_group: 'group' }, session);

		const [scan] = await scans();
		expect(scan).toMatchObject({ group_id: 'group', created_by: session.user.id, public: true });
		expect(result).toMatchObject({ status: 303, location: `/scan/group/${scan.id}` });
		expect(counted()).toEqual([[1, { type: 'local', public: 'false' }]]);
	});

	it('returns paste problems to the form', async () => {
		await insertGroup('group');

		const result = await submit('update', { scan_content: 'a\tb', scan_group: 'group' });

		expect(result).toMatchObject({ status: 400, data: { failedLineCount: 1 } });
		expect(await scans()).toEqual([]);
	});

	describe('system of the group', () => {
		const appendTo = async (system, content, session = null) => {
			await insertGroup('group', { system, isPublic: true });
			const result = await submit(
				'update',
				{ scan_content: content, scan_group: 'group' },
				session
			);
			expect(result.status).toBe(303);
			return (await scans())[0];
		};

		it('is set by the first d-scan that reveals one', async () => {
			expect(await appendTo(null, JITA)).toMatchObject({
				group_id: 'group',
				system: { name: 'Jita' }
			});
		});

		it.each([
			['the same id', { id: 30000142, name: 'Renamed' }, JITA],
			['the same id as text', { id: '30000142', name: 'Jita' }, JITA],
			['the same name without an id', { id: null, name: ' jita ' }, JITA],
			['no system in the d-scan', { id: 30000142, name: 'Jita' }, NO_SYSTEM],
			['a local scan', { id: 30000142, name: 'Jita' }, LOCAL]
		])('keeps the scan in the group: %s', async (_label, system, content) => {
			expect(await appendTo(system, content)).toMatchObject({ group_id: 'group', system });
		});

		it.each([
			['another id', { id: 30000142, name: 'Jita' }],
			['another name without an id', { id: null, name: 'Jita' }],
			['nothing to compare', { name: '' }]
		])('starts a new private group: %s', async (_label, system) => {
			const scan = await appendTo(system, AMARR, owner);

			expect(scan.group_id).not.toBe('group');
			expect(scan).toMatchObject({
				public: false,
				group_owner: 'user-1',
				system: { name: 'Amarr' }
			});
		});
	});
});
