/**
 * Fake ESI behind the mocked `fetchGET` / `fetchPOST` of src/lib/server/wrappers.js.
 */
export const ESI = 'https://esi.evetech.net';
export const IDS_URL = `${ESI}/universe/ids`;
export const AFFILIATION_URL = `${ESI}/characters/affiliation`;
export const DOOMHEIM = 1000001;
export const DETAILS_EXPIRE = 'Thu, 01 Oct 2099 12:00:00 GMT';

/** @param {unknown} data @param {number} [status] @param {Record<string,string>} [headers] */
export const json = (data, status = 200, headers = {}) =>
	new Response(JSON.stringify(data), { status, headers });

/**
 * `characters` maps an id to { name, corporation_id, alliance_id? }, `corporations` maps
 * an id to { alliance_id? }. Unlisted corporations exist without an alliance. Every
 * alliance exists. Names resolve case-insensitively to the canonical name. Ids in `deleted` answer
 * 404 for their details, ids in `failing` do not answer.
 * @param {{ fetchGET: import('vitest').Mock, fetchPOST: import('vitest').Mock }} client
 */
export function fakeEsi(
	{ fetchGET, fetchPOST },
	{ characters = {}, corporations = {}, deleted = [], failing = [] } = {}
) {
	const byName = new Map(
		Object.entries(characters).map(([id, c]) => [
			c.name.toLowerCase(),
			{ id: Number(id), name: c.name }
		])
	);

	fetchPOST.mockImplementation(async (url, body) => {
		if (url === IDS_URL) {
			const found = body.map((name) => byName.get(name.toLowerCase())).filter(Boolean);
			return json(found.length ? { characters: found } : {});
		}
		if (url === AFFILIATION_URL) {
			return json(
				body
					.filter((id) => characters[id])
					.map((id) => ({
						character_id: id,
						corporation_id: characters[id].corporation_id,
						...(characters[id].alliance_id && { alliance_id: characters[id].alliance_id })
					}))
			);
		}
		throw new Error(`unexpected POST ${url}`);
	});

	fetchGET.mockImplementation(async (url) => {
		if (url === `${ESI}/status`) return json({ players: 20_000 });
		const [kind, idText] = url.replace(`${ESI}/`, '').split('/');
		const id = Number(idText);
		if (failing.includes(id)) return null;
		if (kind === 'alliances') return json({ name: `Alliance ${id}`, ticker: `A${id}` });
		if (kind === 'corporations') {
			return json({
				name: `Corp ${id}`,
				ticker: `C${id}`,
				description: 'long text',
				...(corporations[id]?.alliance_id && { alliance_id: corporations[id].alliance_id })
			});
		}
		if (deleted.includes(id) || !characters[id]) {
			return json({ error: 'Character has been deleted!' }, 404);
		}
		return json(
			{
				name: characters[id].name,
				corporation_id: 1, // stale cached value; affiliation must win
				security_status: 1.5,
				description: 'long bio',
				title: 'CEO'
			},
			200,
			{ expires: DETAILS_EXPIRE }
		);
	});
}

/** Bodies POSTed to `url`. */
export const postBodies = (fetchPOST, url) =>
	fetchPOST.mock.calls.filter(([u]) => u === url).map(([, body]) => body);

/** Ids requested with GET /<kind>/{id}. */
export const getIds = (fetchGET, kind) =>
	fetchGET.mock.calls
		.filter(([url]) => url.startsWith(`${ESI}/${kind}/`))
		.map(([url]) => Number(url.split('/').pop()));
