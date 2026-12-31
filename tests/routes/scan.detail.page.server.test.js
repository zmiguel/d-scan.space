/**
 * The scan page and its link preview image, with real database modules (PGlite).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../src/lib/database/client.js', async () =>
	(await import('../helpers/pglite.js')).createTestClient()
);
// The SVG itself, not the picture made from it.
vi.mock('../../src/lib/server/og-render.js', () => ({ renderPng: async (svg) => svg }));

import { closeDb, db } from '../../src/lib/database/client.js';
import { actions, load } from '../../src/routes/scan/[group]/[scan]/+page.server.js';
import { GET } from '../../src/routes/scan/[group]/[scan]/og.png/+server.js';
import { resetData } from '../helpers/pglite.js';

const owner = { user: { id: 'user-1' } };
const local = (pilots) => ({ total_pilots: pilots, total_corporations: 1, alliances: [] });
const dscan = (objects) => ({
	on_grid: { total_objects: objects, objects: [] },
	off_grid: { total_objects: 0, objects: [] }
});

const event = (group, scan, session = null, fields = {}) => {
	const formData = new FormData();
	for (const [key, value] of Object.entries(fields)) formData.set(key, value);
	return {
		params: { group, scan },
		request: new Request('http://localhost/', { method: 'POST', body: formData }),
		locals: { auth: async () => session }
	};
};

const insertGroup = (id, createdBy = null) =>
	db.execute(sql`INSERT INTO dev.scan_groups (id, created_by) VALUES (${id}, ${createdBy})`);

const insertScan = (id, group, type, time, data) =>
	db.execute(sql`
		INSERT INTO dev.scans (id, group_id, scan_type, data, raw_data, created_at)
		VALUES (${id}, ${group}, ${type}, ${JSON.stringify(data)}, '', ${`2026-01-01T${time}Z`})
	`);

beforeAll(() =>
	db.execute(sql`
		INSERT INTO systems (id, name, constellation, region, sec_status)
		VALUES (30000142, 'Jita', 'Kimotoro', 'The Forge', 0.9459)
	`)
);
beforeEach(async () => {
	await resetData(db);
	await db.execute(sql`INSERT INTO auth."user" (id, name) VALUES ('user-1', 'A')`);
	await insertGroup('groupA');
	await insertScan('old', 'groupA', 'directional', '10:00:00', dscan(1));
	await insertScan('paired', 'groupA', 'directional', '11:50:00', dscan(3));
	await insertScan('scanA', 'groupA', 'local', '12:00:00', local(7));
	await insertScan('later', 'groupA', 'directional', '13:00:00', dscan(9));
});
afterAll(() => closeDb());

describe('load', () => {
	it('shows a scan with the latest earlier scan of the other type', async () => {
		const page = await load(event('groupA', 'scanA'));

		expect(page).toMatchObject({
			isPublic: false,
			local: { total_pilots: 7 },
			directional: { on_grid: { total_objects: 3 } },
			pairedScan: { id: 'paired', scan_type: 'directional' }
		});
		expect(page.related.map((row) => row.id)).toEqual(['old', 'paired', 'scanA', 'later']);
		expect(page.related.every((row) => !('data' in row))).toBe(true);
	});

	it('shows a scan alone when no earlier scan of the other type exists', async () => {
		expect(await load(event('groupA', 'old'))).toMatchObject({
			local: null,
			directional: { on_grid: { total_objects: 1 } },
			pairedScan: null
		});
	});

	it('redirects a scan opened under another group to its own group URL', async () => {
		await expect(load(event('groupB', 'scanA'))).rejects.toMatchObject({
			status: 301,
			location: '/scan/groupA/scanA'
		});
	});

	it('answers 404 for an unknown scan', async () => {
		await expect(load(event('groupA', 'missing'))).rejects.toMatchObject({ status: 404 });
	});

	it.each([
		['a visitor on an open group', null, null, { canEditSystem: false, canUpdateScan: true }],
		['the owner', 'user-1', owner, { canEditSystem: true, canUpdateScan: true }],
		['a visitor on an owned group', 'user-1', null, { canEditSystem: false, canUpdateScan: false }]
	])('tells %s what they may do', async (_label, createdBy, session, allowed) => {
		await insertGroup('groupB', createdBy);
		await insertScan('scanB', 'groupB', 'local', '12:00:00', local(1));

		const page = await load(event('groupB', 'scanB', session));

		expect(page).toMatchObject(allowed);
		expect(JSON.stringify(page)).not.toContain('user-1');
	});
});

describe('preview image', () => {
	it('shows the same scans as the page', async () => {
		const svg = await (await GET(event('groupA', 'scanA'))).text();

		expect(svg).toContain('>7 pilots<');
		expect(svg).toContain('3 on grid · 0 off grid');
	});

	it.each([
		['groupA', 'missing'],
		['groupB', 'scanA']
	])('answers 404 for /scan/%s/%s', async (group, scan) => {
		await expect(GET(event(group, scan))).rejects.toMatchObject({ status: 404 });
	});
});

describe('setSystem', () => {
	const setSystem = (session, name) =>
		actions.setSystem(event('owned', 'scanB', session, { system_name: name }));

	beforeEach(() => insertGroup('owned', 'user-1'));

	it('lets the owner set the system once', async () => {
		expect(await setSystem(owner, 'Jita')).toEqual({ success: true });
		expect(await setSystem(owner, 'Jita')).toMatchObject({ status: 409 });

		const { rows } = await db.execute(sql`SELECT system FROM dev.scan_groups WHERE id = 'owned'`);
		expect(rows[0].system).toEqual({
			id: 30000142,
			name: 'Jita',
			constellation: 'Kimotoro',
			region: 'The Forge',
			security: 0.9459
		});
	});

	it.each([
		['visitors', null, 'Jita', 401],
		['other users', { user: { id: 'user-2' } }, 'Jita', 403],
		['an empty name', owner, ' ', 400],
		['an unknown system', owner, 'Nowhere', 400]
	])('refuses %s', async (_label, session, name, status) => {
		expect(await setSystem(session, name)).toMatchObject({ status });
	});
});
