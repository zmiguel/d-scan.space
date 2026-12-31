/**
 * EVE SSO sign-in, sessions and sign-out through the real routes. Real database modules
 * (PGlite); only the EVE SSO responses are faked.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../src/lib/database/client.js', async () =>
	(await import('./helpers/pglite.js')).createTestClient()
);
vi.mock('../src/lib/logger.js', () => ({
	default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

import { authHandle } from '../src/auth.js';
import { closeDb, db } from '../src/lib/database/client.js';
import { seal, unseal } from '../src/lib/server/sealed-cookie.js';
import { GET as callback } from '../src/routes/auth/callback/eveonline/+server.js';
import { load as signInPage } from '../src/routes/auth/signin/+page.server.js';
import { POST as signIn } from '../src/routes/signin/+server.js';
import { POST as signOut } from '../src/routes/signout/+server.js';
import { resetData } from './helpers/pglite.js';

const ORIGIN = 'http://localhost:3000';
const SESSION = 'authjs.session-token';
const PILOT = { CharacterID: 1001, CharacterName: 'Pilot One', CharacterOwnerHash: 'owner-a' };
const ALT = { CharacterID: 1002, CharacterName: 'Pilot Two', CharacterOwnerHash: 'owner-a' };

/** One browser: its cookies survive between requests. */
function createBrowser(origin = ORIGIN) {
	const jar = new Map();
	const options = new Map();

	async function request(handler, path, form) {
		const url = new URL(path, origin);
		const event = {
			url,
			locals: {},
			request: new Request(url, form && { method: 'POST', body: new URLSearchParams(form) }),
			cookies: {
				get: (name) => jar.get(name),
				set: (name, value, opts) => {
					jar.set(name, value);
					options.set(name, opts);
				},
				delete: (name) => jar.delete(name)
			}
		};
		try {
			return await authHandle({ event, resolve: handler });
		} catch (thrown) {
			return thrown;
		}
	}

	const browser = {
		jar,
		options,
		request,
		session: () => request((event) => event.locals.auth(), '/'),
		/** Clicks login and comes back from EVE SSO with `profile`. */
		async signIn(profile, redirectTo = '/') {
			const { location } = await request(signIn, '/signin', { redirectTo });
			const state = new URL(location).searchParams.get('state');
			fakeSso(profile);
			return request(callback, `/auth/callback/eveonline?code=the-code&state=${state}`);
		}
	};
	return browser;
}

function fakeSso(profile) {
	fetch.mockImplementation(async (url) =>
		Response.json(url.endsWith('/token') ? { access_token: 'the-token' } : profile)
	);
}

const users = async () =>
	(await db.execute(sql`SELECT id, name, image, primary_character_id FROM auth."user"`)).rows;
const accounts = async () =>
	(await db.execute(sql`SELECT * FROM auth.account ORDER BY "providerAccountId"`)).rows;

beforeEach(async () => {
	vi.stubEnv('AUTH_SECRET', 'test-secret');
	vi.stubEnv('AUTH_EVEONLINE_ID', 'client');
	vi.stubEnv('AUTH_EVEONLINE_SECRET', 'secret/+');
	vi.stubGlobal('fetch', vi.fn());
	await resetData(db);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});
afterAll(() => closeDb());

describe('sign-in', () => {
	it('sends the browser to EVE SSO', async () => {
		const browser = createBrowser();
		const { status, location } = await browser.request(signIn, '/signin', { redirectTo: '/stats' });

		const url = new URL(location);
		expect(status).toBe(303);
		expect(url.origin + url.pathname).toBe('https://login.eveonline.com/v2/oauth/authorize');
		expect(Object.fromEntries(url.searchParams)).toEqual({
			response_type: 'code',
			client_id: 'client',
			redirect_uri: `${ORIGIN}/auth/callback/eveonline`,
			scope: 'publicData',
			state: expect.stringMatching(/^[\w-]{43}$/)
		});
	});

	it('creates a user for a new character and stores no tokens', async () => {
		const browser = createBrowser();
		const response = await browser.signIn(PILOT, '/scans?page=2');

		expect(response).toMatchObject({ status: 302, location: '/scans?page=2' });
		const [user, ...otherUsers] = await users();
		expect(otherUsers).toEqual([]);
		expect(user).toMatchObject({ name: 'Pilot One', primary_character_id: 1001 });
		expect(await accounts()).toEqual([
			{
				userId: user.id,
				type: 'oauth',
				provider: 'eveonline',
				providerAccountId: '1001',
				character_name: 'Pilot One',
				character_image: 'https://image.eveonline.com/Character/1001_128.jpg',
				character_owner_hash: 'owner-a',
				access_token: null,
				refresh_token: null,
				id_token: null,
				expires_at: null,
				token_type: null,
				scope: null,
				session_state: null
			}
		]);
		expect([...browser.jar.keys()]).toEqual([SESSION]);
		expect(await browser.session()).toEqual({
			user: { id: user.id, name: 'Pilot One', image: user.image },
			eve: {
				characterName: 'Pilot One',
				linkedCharacters: [
					{ characterId: 1001, name: 'Pilot One', image: user.image, isPrimary: true }
				]
			}
		});
	});

	it('trades the code with the client credentials', async () => {
		await createBrowser().signIn(PILOT);

		const [[tokenUrl, tokenRequest], [verifyUrl, verifyRequest]] = fetch.mock.calls;
		expect(tokenUrl).toBe('https://login.eveonline.com/v2/oauth/token');
		expect(tokenRequest.headers.Authorization).toBe(`Basic ${btoa('client:secret%2F%2B')}`);
		expect(Object.fromEntries(tokenRequest.body)).toEqual({
			grant_type: 'authorization_code',
			code: 'the-code',
			redirect_uri: `${ORIGIN}/auth/callback/eveonline`
		});
		expect(verifyUrl).toBe('https://login.eveonline.com/oauth/verify');
		expect(verifyRequest.headers.Authorization).toBe('Bearer the-token');
	});

	it('returns to the same user and refreshes the character', async () => {
		await createBrowser().signIn(PILOT);
		const [user] = await users();
		const browser = createBrowser();
		await browser.signIn({ ...PILOT, CharacterName: 'Renamed' });

		expect((await browser.session()).user.id).toBe(user.id);
		expect(await users()).toEqual([user]);
		expect(await accounts()).toMatchObject([{ character_name: 'Renamed' }]);
	});

	it('links another character to the signed-in user', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		await browser.signIn(ALT);

		expect(await users()).toHaveLength(1);
		const { user, eve } = await browser.session();
		expect(user.name).toBe('Pilot One');
		expect(eve.linkedCharacters.map(({ name, isPrimary }) => [name, isPrimary])).toEqual([
			['Pilot One', true],
			['Pilot Two', false]
		]);
	});

	it("does not take over another user's character", async () => {
		await createBrowser().signIn(ALT);
		const browser = createBrowser();
		await browser.signIn(PILOT);
		const before = await accounts();
		const response = await browser.signIn(ALT, '/stats');

		expect(response.location).toBe('/auth/signin?error=linked&redirectTo=%2Fstats');
		expect(await accounts()).toEqual(before);
		const { user, eve } = await browser.session();
		expect(user.name).toBe('Pilot One');
		expect(eve.linkedCharacters.map(({ name }) => name)).toEqual(['Pilot One']);
		const page = await browser.request(signInPage, response.location);
		expect(page.error).toContain('already linked');
	});

	it('does not create a second user when the database fails', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		const select = db.select.bind(db);
		vi.spyOn(db, 'select').mockImplementation((fields) => {
			if ('primaryCharacterId' in fields) throw new Error('db down');
			return select(fields);
		});
		const response = await browser.signIn(ALT);
		vi.restoreAllMocks();

		expect(response.location).toBe('/auth/signin?error=failed&redirectTo=%2F');
		expect(await users()).toHaveLength(1);
		expect((await browser.session()).eve.linkedCharacters).toHaveLength(1);
	});

	it('gives a transferred character a new user and ends the old session', async () => {
		const seller = createBrowser();
		await seller.signIn(PILOT);
		await seller.signIn(ALT);
		const [sellerUser] = await users();
		const buyer = createBrowser();
		await buyer.signIn({ ...ALT, CharacterOwnerHash: 'owner-b' });

		expect((await buyer.session()).user.id).not.toBe(sellerUser.id);
		// The seller's session was last signed in with the character that is gone.
		expect(await seller.session()).toBeNull();
		expect(seller.jar.has(SESSION)).toBe(false);
	});

	it('refuses to add a character to a session that has ended', async () => {
		const seller = createBrowser();
		await seller.signIn(PILOT);
		await seller.signIn(ALT);
		await createBrowser().signIn({ ...ALT, CharacterOwnerHash: 'owner-b' });
		const before = await accounts();
		const third = { ...PILOT, CharacterID: 1003, CharacterName: 'Pilot Three' };
		const response = await seller.signIn(third);

		expect(response.location).toBe('/auth/signin?error=ended&redirectTo=%2F');
		expect(await accounts()).toEqual(before);
		expect(await seller.session()).toBeNull();

		await seller.signIn(PILOT);
		await seller.signIn(third);
		const { eve } = await seller.session();
		expect(eve.linkedCharacters.map(({ name }) => name)).toEqual(['Pilot One', 'Pilot Three']);
	});

	it('does not trust a session when its owner check fails', async () => {
		const seller = createBrowser();
		await seller.signIn(PILOT);
		await seller.signIn(ALT);
		await createBrowser().signIn({ ...ALT, CharacterOwnerHash: 'owner-b' });
		const before = await accounts();
		vi.spyOn(db, 'select').mockImplementationOnce(() => {
			throw new Error('db down');
		});
		const response = await seller.signIn({ ...PILOT, CharacterID: 1003 });

		expect(response.location).toBe('/auth/signin?error=failed&redirectTo=%2F');
		expect(await accounts()).toEqual(before);
	});

	it('still links to a session from before character ids were stored', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		const [{ id: sub }] = await users();
		browser.jar.set(SESSION, seal(SESSION, { sub }, 60));
		await browser.signIn(ALT);

		expect((await browser.session()).eve.linkedCharacters).toHaveLength(2);
	});

	it('keeps the user when their only character comes back with a new owner', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		await browser.signIn({ ...PILOT, CharacterOwnerHash: 'owner-b' });

		expect(await users()).toHaveLength(1);
		expect((await browser.session()).user.name).toBe('Pilot One');
	});

	it('gives a user without a main character the one that signs in', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		await db.execute(sql`UPDATE auth."user" SET primary_character_id = NULL`);
		await browser.signIn(ALT);

		expect(await users()).toMatchObject([{ name: 'Pilot Two', primary_character_id: 1002 }]);
	});

	it.each([
		['a state from another browser', 'code=the-code&state=forged'],
		['no state', 'code=the-code'],
		['a cancelled sign-in', 'error=access_denied']
	])('rejects %s', async (_, query) => {
		const browser = createBrowser();
		await browser.request(signIn, '/signin', { redirectTo: '/stats' });
		const response = await browser.request(callback, `/auth/callback/eveonline?${query}`);

		expect(response.location).toBe('/auth/signin?error=failed&redirectTo=%2Fstats');
		expect(fetch).not.toHaveBeenCalled();
		expect(browser.jar.size).toBe(0);
	});

	it('rejects a callback without the state cookie', async () => {
		const response = await createBrowser().request(callback, '/auth/callback/eveonline?code=x');
		expect(response.location).toBe('/auth/signin?error=failed&redirectTo=%2F');
		expect(fetch).not.toHaveBeenCalled();
	});

	it('rejects a profile without an owner', async () => {
		const response = await createBrowser().signIn({ CharacterID: 1001, CharacterName: 'X' });
		expect(response.location).toBe('/auth/signin?error=denied&redirectTo=%2F');
		expect(await users()).toEqual([]);
	});

	it('reports an EVE SSO failure', async () => {
		const browser = createBrowser();
		const { location } = await browser.request(signIn, '/signin', {});
		fetch.mockResolvedValue(Response.json({ error: 'invalid_grant' }, { status: 400 }));
		const state = new URL(location).searchParams.get('state');
		const response = await browser.request(
			callback,
			`/auth/callback/eveonline?code=used&state=${state}`
		);

		expect(response.location).toBe('/auth/signin?error=failed&redirectTo=%2F');
		expect(await browser.session()).toBeNull();
	});

	it('never redirects to another site', async () => {
		const response = await createBrowser().signIn(PILOT, 'https://evil.example/');
		expect(response.location).toBe('/');
	});
});

describe('session', () => {
	it('is null without a cookie and drops invalid cookies', async () => {
		const browser = createBrowser();
		expect(await browser.session()).toBeNull();
		browser.jar.set(SESSION, 'garbage');
		expect(await browser.session()).toBeNull();
		expect(browser.jar.size).toBe(0);
	});

	it('is renewed on every visit', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		const [{ id: sub }] = await users();
		const owner = { sub, characterId: 1001, characterOwnerHash: 'owner-a' };
		browser.jar.set(SESSION, seal(SESSION, owner, 60));
		await browser.session();

		const token = unseal(SESSION, browser.jar.get(SESSION));
		expect(token).toMatchObject(owner);
		expect(token.exp - token.iat).toBe(30 * 24 * 60 * 60);
		expect(browser.options.get(SESSION)).toEqual({
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: false,
			maxAge: 30 * 24 * 60 * 60
		});
	});

	it('uses secure cookies on https', async () => {
		const browser = createBrowser('https://d-scan.example');
		await browser.signIn(PILOT);

		expect([...browser.jar.keys()]).toEqual([`__Secure-${SESSION}`]);
		expect(browser.options.get(`__Secure-${SESSION}`).secure).toBe(true);
	});

	it('is dropped when the user is gone', async () => {
		const browser = createBrowser();
		browser.jar.set(SESSION, seal(SESSION, { sub: 'nobody' }, 60));
		expect(await browser.session()).toBeNull();
		expect(browser.jar.size).toBe(0);
	});

	it('survives a database failure', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		vi.spyOn(db, 'select').mockImplementation(() => {
			throw new Error('db down');
		});
		expect(await browser.session()).toBeNull();
		vi.restoreAllMocks();
		expect((await browser.session()).user.name).toBe('Pilot One');
	});

	it('is read once per request', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		const select = vi.spyOn(db, 'select');
		await browser.request(
			(event) => Promise.all([event.locals.auth(), event.locals.auth()]),
			'/my-scans'
		);
		expect(select).toHaveBeenCalledTimes(3);
	});
});

describe('sign-out', () => {
	it('ends the session and stays on the site', async () => {
		const browser = createBrowser();
		await browser.signIn(PILOT);
		const response = await browser.request(signOut, '/signout', { redirectTo: '/stats' });

		expect(response).toMatchObject({ status: 303, location: '/stats' });
		expect(browser.jar.size).toBe(0);
	});
});

describe('/auth/signin', () => {
	it('explains the error and keeps the way back', async () => {
		const page = await createBrowser().request(
			signInPage,
			'/auth/signin?error=linked&redirectTo=/stats'
		);
		expect(page).toEqual({
			redirectTo: '/stats',
			error: expect.stringContaining('already linked')
		});
	});

	it('has a message for unknown errors', async () => {
		const page = await createBrowser().request(signInPage, '/auth/signin?error=constructor');
		expect(page.error).toContain('Please try again');
	});

	it('skips the form for signed-in users', async () => {
		const browser = createBrowser();
		expect(await browser.request(signInPage, '/auth/signin')).toMatchObject({ error: null });
		await browser.signIn(PILOT);
		const page = await browser.request(signInPage, '/auth/signin?redirectTo=/stats');
		expect(page).toMatchObject({ status: 303, location: '/stats' });
	});
});
