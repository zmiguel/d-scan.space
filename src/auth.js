/**
 * EVE SSO sign-in (OAuth 2 authorization code flow) and encrypted cookie sessions.
 *
 * The app only uses EVE SSO for identity (`publicData` scope) and makes no authenticated
 * ESI calls, so the access token is used once to read the character and never stored.
 */
import { randomBytes } from 'node:crypto';
import { redirect } from '@sveltejs/kit';
import logger from '#lib/logger.js';
import { getUserSession, linkCharacter } from '#lib/database/accounts.js';
import { USER_AGENT } from '#lib/server/constants.js';
import { enforceOwnerOnSignIn, validateSessionOwner } from '#lib/server/eve-ownership.js';
import { safeRedirectPath } from '#lib/server/redirects.js';
import { seal, unseal } from '#lib/server/sealed-cookie.js';

const AUTHORIZE_URL = 'https://login.eveonline.com/v2/oauth/authorize';
const TOKEN_URL = 'https://login.eveonline.com/v2/oauth/token';
// shortcut: CCP deprecated this URL in 2021 but still serves it; if sign-ins start failing
// here, move to /v2/oauth/verify after checking that it returns the same CharacterOwnerHash.
const VERIFY_URL = 'https://login.eveonline.com/oauth/verify';
/** Registered in the CCP developer portal; served by src/routes/auth/callback/eveonline. */
const CALLBACK_PATH = '/auth/callback/eveonline';
const SSO_TIMEOUT_MS = 15_000;

/** Sessions end after 30 days without a visit; every session read renews them. */
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
const STATE_MAX_AGE = 15 * 60;

/** The names Auth.js used, so sessions from before it was removed stay valid. */
function cookieName(kind, url) {
	return `${url.protocol === 'https:' ? '__Secure-' : ''}authjs.${kind}`;
}

function cookieOptions(url) {
	return { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' };
}

function readCookie({ cookies, url }, kind) {
	const name = cookieName(kind, url);
	return unseal(name, cookies.get(name));
}

function writeCookie({ cookies, url }, kind, payload, maxAge) {
	const name = cookieName(kind, url);
	cookies.set(name, seal(name, payload, maxAge), { ...cookieOptions(url), maxAge });
}

function clearCookie({ cookies, url }, kind) {
	cookies.delete(cookieName(kind, url), cookieOptions(url));
}

function writeSession(event, { sub, characterId, characterOwnerHash }) {
	writeCookie(event, 'session-token', { sub, characterId, characterOwnerHash }, SESSION_MAX_AGE);
}

/** Resolves the session cookie and renews it; drops it when it is no longer valid. */
async function readSession(event) {
	if (!event.cookies.get(cookieName('session-token', event.url))) return null;

	const token = readCookie(event, 'session-token');
	if (!token?.sub || !(await validateSessionOwner(token))) {
		clearCookie(event, 'session-token');
		return null;
	}

	let session;
	try {
		session = await getUserSession(token.sub, token.characterId);
	} catch (err) {
		// Keep the cookie: a database hiccup must not sign everyone out.
		logger.error({ err }, 'Failed to load the session');
		return null;
	}

	if (session) writeSession(event, token);
	else clearCookie(event, 'session-token');
	return session;
}

/**
 * Adds `locals.auth()`, which resolves to the session or null. Layout and page loads both
 * call it and it runs several queries, so the result is kept for the request.
 * @type {import('@sveltejs/kit/hooks').Handle}
 */
export async function authHandle({ event, resolve }) {
	let pending;
	event.locals.auth = () => (pending ??= readSession(event));
	return resolve(event);
}

/** Sends the browser to EVE SSO. Signed-in users link the character they pick there. */
export async function signIn(event) {
	const formData = await event.request.formData();
	const state = randomBytes(32).toString('base64url');
	const redirectTo = safeRedirectPath(formData.get('redirectTo'));
	writeCookie(event, 'state', { state, redirectTo }, STATE_MAX_AGE);

	const params = new URLSearchParams({
		response_type: 'code',
		client_id: process.env.AUTH_EVEONLINE_ID ?? '',
		redirect_uri: event.url.origin + CALLBACK_PATH,
		scope: 'publicData',
		state
	});
	redirect(303, `${AUTHORIZE_URL}?${params}`, { external: true });
}

export async function signOut(event) {
	const formData = await event.request.formData();
	clearCookie(event, 'session-token');
	redirect(303, safeRedirectPath(formData.get('redirectTo')));
}

async function fetchSso(url, init) {
	const response = await fetch(url, {
		...init,
		headers: { ...init.headers, Accept: 'application/json', 'User-Agent': USER_AGENT },
		signal: AbortSignal.timeout(SSO_TIMEOUT_MS)
	});
	if (!response.ok) {
		const body = (await response.text()).slice(0, 200);
		throw new Error(`EVE SSO answered ${response.status} on ${new URL(url).pathname}: ${body}`);
	}
	return response.json();
}

/** Trades the authorization code for the character that signed in. */
async function fetchProfile(code, origin) {
	const credentials = [process.env.AUTH_EVEONLINE_ID, process.env.AUTH_EVEONLINE_SECRET]
		.map((part) => encodeURIComponent(part ?? ''))
		.join(':');
	const { access_token } = await fetchSso(TOKEN_URL, {
		method: 'POST',
		headers: { Authorization: `Basic ${btoa(credentials)}` },
		body: new URLSearchParams({
			grant_type: 'authorization_code',
			code,
			redirect_uri: origin + CALLBACK_PATH
		})
	});
	return fetchSso(VERIFY_URL, { headers: { Authorization: `Bearer ${access_token}` } });
}

/**
 * Signs in the character EVE SSO sent back.
 * @returns {Promise<string | null>} error code for /auth/signin, null on success
 */
async function signInCharacter(event, pending) {
	const { searchParams, origin } = event.url;
	const code = searchParams.get('code');
	if (!pending || searchParams.get('state') !== pending.state || !code) {
		logger.warn(
			{ ssoError: searchParams.get('error'), hasState: Boolean(pending) },
			'EVE sign-in rejected: cancelled, expired or not started here'
		);
		return 'failed';
	}

	try {
		const profile = await fetchProfile(code, origin);
		// Before the ownership check: that can unlink the character this session depends on.
		const token = readCookie(event, 'session-token');
		const session = await event.locals.auth();
		if (token && !session) {
			// Going on would give the character a new user instead of the one of this session.
			// readSession keeps the cookie only when the database failed.
			return event.cookies.get(cookieName('session-token', event.url)) ? 'failed' : 'ended';
		}
		if (!(await enforceOwnerOnSignIn(profile))) return 'denied';

		const userId = await linkCharacter(profile, session?.user.id);
		if (!userId) return 'linked';

		writeSession(event, {
			sub: userId,
			characterId: profile.CharacterID,
			characterOwnerHash: profile.CharacterOwnerHash
		});
		return null;
	} catch (err) {
		logger.error({ err }, 'EVE sign-in failed');
		return 'failed';
	}
}

/** Handles the redirect back from EVE SSO. */
export async function completeSignIn(event) {
	const pending = readCookie(event, 'state');
	clearCookie(event, 'state');

	const redirectTo = pending?.redirectTo ?? '/';
	const error = await signInCharacter(event, pending);
	redirect(302, error ? `/auth/signin?${new URLSearchParams({ error, redirectTo })}` : redirectTo);
}
