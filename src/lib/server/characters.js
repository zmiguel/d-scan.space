/**
 * Characters with their corporation and alliance, kept current from ESI.
 *
 * - `resolveCharacters` (local scans) returns the stored characters for a list of names.
 *   It fetches the missing and stale ones first.
 * - `refreshCharacters` (updater) refetches the given stored characters.
 *
 * Both fetch everything first and store it in one step. A corporation or alliance shared
 * by several pilots is therefore requested once. Flow:
 * 1. names → ids with POST /universe/ids (≤500 names per request, case-insensitive,
 *    returns canonical names; unknown names are omitted and negatively cached),
 * 2. ids → corporation/alliance with POST /characters/affiliation (≤1000 ids). This
 *    route is never stale for affiliations (GET /characters/{id} is cached for days).
 *    Deleted characters are reported in the Doomheim corporation and are biomassed
 *    here, *before* their details are requested: GET /characters/{id} would answer 404
 *    and spend ESI error budget,
 * 3. details (name, security status) with GET /characters/{id} for living characters,
 * 4. persistence: alliances → corporations → characters, skipping characters whose
 *    corporation/alliance could not be stored so one failed ESI lookup does not abort
 *    the whole batch on a foreign key,
 * 5. a corporation whose refreshed members report another alliance is moved to it with
 *    all of its members, without waiting for its own refresh.
 *
 * Concurrency, retries and rate limiting are handled by the ESI client (wrappers.js).
 */
import { addOrUpdateCorporations } from './corporations.js';
import { addOrUpdateAlliances } from './alliances.js';
import {
	addOrUpdateCharactersDB,
	biomassCharacters,
	getCharactersByName
} from '../database/characters.js';
import { applyCorporationAllianceChange, getCorporationsByID } from '../database/corporations.js';
import { getAlliancesByID } from '../database/alliances.js';
import { chunk } from '../database/batching.js';
import { isStale } from '../database/refresh.js';
import { cacheHitCounter, cacheMissCounter } from './metrics.js';
import { fetchGET, fetchPOST } from './wrappers.js';
import { withSpan } from './tracer.js';
import logger from '../logger.js';
import { DOOMHEIM_ID, ESI_AFFILIATION_BATCH, ESI_IDS_BATCH } from './constants.js';
import { isKnownUnresolvable, rememberUnresolvable } from './unresolved-names.js';

const ESI = 'https://esi.evetech.net';

/**
 * Character details. 404 means the character was deleted: it is biomassed.
 * @param {number} id
 */
async function getCharacterFromESI(id) {
	const response = await fetchGET(`${ESI}/characters/${id}`);

	if (!response) {
		logger.error({ characterId: id }, 'Failed to fetch character: no response');
		return null;
	}

	if (response.status === 404) {
		// "Character has been deleted!"
		await biomassCharacters([id]);
		return null;
	}

	if (!response.ok) {
		logger.error({ characterId: id, status: response.status }, 'Failed to fetch character');
		return null;
	}

	const characterInfo = await response.json();
	characterInfo.id = id;
	delete characterInfo.description;
	delete characterInfo.title;

	// ESI caches character details; remember until when so we do not refetch early.
	const expires = Date.parse(response.headers.get('expires') ?? '');
	if (!Number.isNaN(expires)) {
		characterInfo.esi_cache_expires = new Date(expires);
	}

	return characterInfo;
}

/**
 * POSTs `items` in batches and returns the parsed JSON bodies of successful batches.
 * A failed batch is logged and skipped (its items are simply not resolved).
 * @template T
 * @param {string} url
 * @param {T[]} items
 * @param {number} batchSize
 * @returns {Promise<any[]>}
 */
async function postInBatches(url, items, batchSize) {
	const batches = chunk(items, batchSize);
	const bodies = await Promise.all(
		batches.map(async (batch) => {
			const response = await fetchPOST(url, batch);
			if (!response || !response.ok) {
				logger.error(
					{ url, status: response?.status ?? null, batchSize: batch.length },
					'ESI batch request failed'
				);
				return null;
			}
			return response.json();
		})
	);
	return bodies.filter((body) => body != null);
}

/**
 * Resolves character names to ids. Names ESI does not know are negatively cached.
 * @param {string[]} names
 * @returns {Promise<Array<{ id: number, name: string }>>}
 */
async function resolveCharacterNames(names) {
	return withSpan('server.characters.names_to_ids', async (span) => {
		const toResolve = names.filter((name) => !isKnownUnresolvable(name));
		const bodies = await postInBatches(`${ESI}/universe/ids`, toResolve, ESI_IDS_BATCH);
		const found = bodies.flatMap((body) => body?.characters ?? []);

		// Only cache misses from batches that actually succeeded.
		if (bodies.length === Math.ceil(toResolve.length / ESI_IDS_BATCH)) {
			const foundNames = new Set(found.map((c) => c.name.toLowerCase()));
			rememberUnresolvable(toResolve.filter((name) => !foundNames.has(name.toLowerCase())));
		}

		span.setAttributes({
			'characters.names_requested': names.length,
			'characters.names_skipped_cached_miss': names.length - toResolve.length,
			'characters.ids_found': found.length
		});
		return found;
	});
}

/**
 * Current corporation/alliance for character ids.
 * @param {number[]} ids
 * @returns {Promise<Array<{ character_id: number, corporation_id: number, alliance_id?: number }>>}
 */
async function idsToAffiliations(ids) {
	return withSpan('server.characters.ids_to_affiliations', async (span) => {
		const bodies = await postInBatches(`${ESI}/characters/affiliation`, ids, ESI_AFFILIATION_BATCH);
		const affiliations = bodies.flat();
		span.setAttributes({
			'characters.ids_requested': ids.length,
			'characters.affiliations_found': affiliations.length
		});
		return affiliations;
	});
}

/**
 * Splits affiliations into living characters and biomassed (Doomheim) ones, marking the
 * latter as deleted.
 */
async function separateBiomassed(affiliations) {
	const living = affiliations.filter((a) => a.corporation_id !== DOOMHEIM_ID);
	const deletedIds = affiliations
		.filter((a) => a.corporation_id === DOOMHEIM_ID)
		.map((a) => a.character_id);
	await biomassCharacters(deletedIds);
	return living;
}

/**
 * Full character records (details + current affiliation) for ids, from ESI.
 * Deleted characters are biomassed and left out.
 * @param {number[]} ids
 */
async function idsToCharacters(ids) {
	return await withSpan(
		'server.characters.ids_to_characters',
		async (span) => {
			const living = await separateBiomassed(await idsToAffiliations(ids));

			const details = await Promise.all(living.map((a) => getCharacterFromESI(a.character_id)));

			const characters = [];
			details.forEach((character, index) => {
				if (!character) return;
				character.corporation_id = living[index].corporation_id;
				character.alliance_id = living[index].alliance_id ?? null;
				characters.push(character);
			});

			span.setAttributes({
				'characters.living': living.length,
				'characters.fetched': characters.length
			});
			return characters;
		},
		{ 'characters.ids_requested': ids.length }
	);
}

/**
 * Alliance per corporation as reported by its members. Corporations whose members
 * disagree (should not happen) are left out.
 * @param {Array<{ corporation_id: number, alliance_id: number | null }>} characters
 * @returns {Map<number, number | null>}
 */
function allianceByCorporation(characters) {
	const byCorp = new Map();
	const conflicted = new Set();
	for (const { corporation_id: corpId, alliance_id: allianceId } of characters) {
		if (byCorp.has(corpId) && byCorp.get(corpId) !== allianceId) conflicted.add(corpId);
		byCorp.set(corpId, allianceId);
	}
	for (const corpId of conflicted) byCorp.delete(corpId);
	return byCorp;
}

/**
 * Stores characters with their corporations and alliances. Characters whose
 * corporation or alliance could not be stored (ESI failure) are skipped instead of
 * failing the whole batch on the foreign key; they are refreshed on a later scan/run.
 * @returns {Promise<any[]>} the characters that were stored
 */
async function storeCharacters(data) {
	return withSpan('server.characters.add_or_update', async (span) => {
		if (data.length === 0) return [];

		const corpIDs = [
			...new Set(data.map((char) => char.corporation_id).filter((id) => id != null))
		];
		const allianceIDs = [
			...new Set(data.map((char) => char.alliance_id).filter((id) => id != null))
		];

		await addOrUpdateAlliances(allianceIDs);
		await addOrUpdateCorporations(corpIDs);

		const [storedCorps, storedAlliances] = await Promise.all([
			getCorporationsByID(corpIDs),
			getAlliancesByID(allianceIDs)
		]);
		const corpSet = new Set(storedCorps.map((c) => c.id));
		const allianceSet = new Set(storedAlliances.map((a) => a.id));

		const storable = data.filter(
			(char) =>
				corpSet.has(char.corporation_id) &&
				(char.alliance_id == null || allianceSet.has(char.alliance_id))
		);
		const skipped = data.length - storable.length;
		if (skipped > 0) {
			logger.warn(
				{ skipped },
				'Skipped characters whose corporation/alliance could not be fetched from ESI'
			);
		}

		await addOrUpdateCharactersDB(storable);

		const reported = allianceByCorporation(storable);
		let allianceChanges = 0;
		for (const { id, alliance_id } of storedCorps) {
			if (!reported.has(id) || reported.get(id) === alliance_id) continue;
			await applyCorporationAllianceChange(id, reported.get(id));
			allianceChanges++;
		}

		span.setAttributes({
			'characters.storable': storable.length,
			'characters.skipped': skipped,
			'characters.corporation_alliance_changes': allianceChanges
		});
		return storable;
	});
}

/** Characters that are not stored yet, by name. @param {string[]} names */
async function fetchByName(names) {
	if (names.length === 0) return [];
	return withSpan(
		'server.characters.add_from_esi',
		async () => {
			const resolved = await resolveCharacterNames(names);
			return idsToCharacters(resolved.map((c) => c.id));
		},
		{ 'characters.add_from_esi': names.length }
	);
}

/** Details and affiliation of stored characters. @param {any[]} stored */
async function fetchDetails(stored) {
	if (stored.length === 0) return [];
	return withSpan(
		'server.characters.update_from_esi',
		async () => idsToCharacters(stored.map((char) => char.id)),
		{ 'characters.update_from_esi': stored.length }
	);
}

/** Stored characters with their current affiliation. @param {any[]} stored */
async function fetchAffiliations(stored) {
	if (stored.length === 0) return [];
	return withSpan(
		'server.characters.update_affiliations_from_esi',
		async () => {
			const living = await separateBiomassed(await idsToAffiliations(stored.map((c) => c.id)));
			const byId = new Map(living.map((a) => [a.character_id, a]));
			return stored
				.filter((char) => byId.has(char.id))
				.map((char) => ({
					...char,
					corporation_id: byId.get(char.id).corporation_id,
					alliance_id: byId.get(char.id).alliance_id ?? null
				}));
		},
		{ 'characters.update_affiliations_from_esi': stored.length }
	);
}

/**
 * ESI caches character details for days, so they are refetched only after that cache
 * expired. Until then the affiliation, which is never stale, is enough.
 * @param {any[]} stored
 */
async function fetchCurrent(stored) {
	const now = Date.now();
	const isCached = (char) => char.esi_cache_expires?.getTime() > now;
	const fetched = await Promise.all([
		fetchDetails(stored.filter((char) => !isCached(char))),
		fetchAffiliations(stored.filter(isCached))
	]);
	return fetched.flat();
}

/**
 * Refetches stored characters from ESI.
 * @param {any[]} stored character rows
 * @returns {Promise<any[]>} the characters that could be refreshed
 */
export async function refreshCharacters(stored) {
	return storeCharacters(await fetchCurrent(stored));
}

/**
 * Stored characters for names, with corporation and alliance names. Missing and stale
 * characters are fetched from ESI first. Names ESI does not know are left out. Stale
 * characters it could not refresh are returned as they were.
 * @param {string[]} names unique regardless of case
 * @returns {Promise<Awaited<ReturnType<typeof getCharactersByName>>>}
 */
export async function resolveCharacters(names) {
	return withSpan('server.characters.resolve', async (span) => {
		const stored = await getCharactersByName(names);
		const storedNames = new Set(stored.map((c) => c.name.toLowerCase()));
		const missing = names.filter((name) => !storedNames.has(name.toLowerCase()));
		const stale = stored.filter(isStale);
		const fresh = stored.length - stale.length;

		cacheHitCounter.add(fresh, { resource: 'character' });
		cacheMissCounter.add(missing.length + stale.length, { resource: 'character' });
		span.setAttributes({
			'characters.requested_count': names.length,
			'characters.missing_count': missing.length,
			'characters.stale_count': stale.length,
			'characters.good_count': fresh,
			'characters.cache_hit_rate': ((fresh / names.length) * 100).toFixed(2)
		});
		logger.info(`Missing: ${missing.length}, Stale: ${stale.length}, Good: ${fresh}`);

		if (missing.length === 0 && stale.length === 0) return stored;

		const fetched = await Promise.all([fetchByName(missing), fetchCurrent(stale)]);
		await storeCharacters(fetched.flat());

		// All names, not only the fetched ones: a corporation that changed alliance moves
		// its fresh members too.
		const resolved = await getCharactersByName(names);
		span.setAttributes({
			'characters.final_count': resolved.length,
			'characters.unresolved_count': names.length - resolved.length
		});
		return resolved;
	});
}
