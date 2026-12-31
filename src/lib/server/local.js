/**
 * File for all Local Scan related functions
 */

import { updateCharactersLastSeen } from '../database/characters.js';
import { updateCorporationsLastSeen } from '../database/corporations.js';
import { updateAlliancesLastSeen } from '../database/alliances.js';
import { resolveCharacters } from './characters.js';
import { withSpan } from './tracer';
import { scanItemsCount, scanDuration } from './metrics';

/**
 * Removes duplicate names case-insensitively, keeping the first spelling. EVE character
 * names are unique regardless of case, so "bob" and "Bob" are the same pilot.
 * @param {string[]} names
 */
export function uniqueNames(names) {
	const byKey = new Map();
	for (const name of names) {
		const key = name.toLowerCase();
		if (!byKey.has(key)) byKey.set(key, name);
	}
	return [...byKey.values()];
}

export async function createNewLocalScan(data) {
	return await withSpan(
		'server.local.create_new',
		async (span) => {
			const startTime = Date.now();
			// Remove duplicates (case-insensitive)
			data = uniqueNames(data);

			span.setAttributes({
				'scan.type': 'local',
				'scan.raw_character_count': data.length
			});

			const allCharacters = await resolveCharacters(data);
			await updateLastSeen(allCharacters);

			/* process scan data & build scan json
			 *
			 * Format:
			 * {
			 *   alliances: [
			 * 	 {
			 * 		 name: "Alliance Name",
			 *      ticker: "ABC",
			 * 		 corporations: [
			 * 			 {
			 * 				 name: "Corp Name",
			 *          ticker: "DEF",
			 * 				 characters: [
			 * 					 {
			 *              name: "Character Name",
			 *              sec_status: 0.0,
			 *            },
			 * 				 ],
			 * 			 character_count: 0
			 * 			 },
			 * 			 ...
			 * 		 ],
			 *    corporation_count: 0
			 * 	 character_count: 0
			 * 	 },
			 * 	 ...
			 *  ],
			 */

			/** @type {{
				alliances: Array<any>;
				total_alliances: number;
				total_corporations: number;
				total_pilots: number;
			}} */
			const formattedData = {
				alliances: [],
				total_alliances: 0,
				total_corporations: 0,
				total_pilots: 0
			};

			const alliancesMap = new Map();

			allCharacters.forEach((character) => {
				const {
					alliance_id,
					alliance_name,
					alliance_ticker,
					corporation_id,
					corporation_name,
					corporation_ticker,
					id,
					name,
					sec_status
				} = character;

				if (!alliancesMap.has(alliance_name)) {
					alliancesMap.set(alliance_name, {
						id: alliance_id,
						name: alliance_name,
						ticker: alliance_ticker,
						corporations: new Map(),
						corporation_count: 0,
						character_count: 0
					});
				}

				const alliance = alliancesMap.get(alliance_name);

				if (!alliance.corporations.has(corporation_name)) {
					alliance.corporations.set(corporation_name, {
						id: corporation_id,
						name: corporation_name,
						ticker: corporation_ticker,
						characters: [],
						character_count: 0
					});
					alliance.corporation_count++;
				}

				const corporation = alliance.corporations.get(corporation_name);
				corporation.characters.push({ id, name, sec_status });
				corporation.character_count++;
				alliance.character_count++;
			});

			formattedData.alliances = Array.from(alliancesMap.values()).map((alliance) => {
				alliance.corporations = Array.from(alliance.corporations.values());
				alliance.corporations.forEach((corporation) => {
					corporation.characters.sort((a, b) => a.name.localeCompare(b.name));
				});
				alliance.corporations.sort((a, b) => b.character_count - a.character_count);
				return alliance;
			});

			formattedData.alliances.sort((a, b) => b.character_count - a.character_count);

			// Pilots without an alliance form a group of their own, which is not an alliance.
			const totalAlliances = formattedData.alliances.filter((a) => a.id != null).length;
			const totalCorporations = formattedData.alliances.reduce(
				(acc, alliance) => acc + alliance.corporation_count,
				0
			);
			const totalPilots = allCharacters.length;

			formattedData.total_alliances = totalAlliances;
			formattedData.total_corporations = totalCorporations;
			formattedData.total_pilots = totalPilots;

			span.setAttributes({
				'scan.processed_characters': totalPilots,
				'scan.alliances_count': totalAlliances,
				'scan.corporations_count': totalCorporations
			});

			// Record scan metrics (scans_processed_total is counted by the route once stored)
			const duration = Date.now() - startTime;
			scanItemsCount.record(data.length, { type: 'local' });
			scanDuration.record(duration / 1000, { type: 'local' });

			return formattedData;
		},
		{
			'operation.type': 'local_scan_creation'
		}
	);
}
async function updateLastSeen(characters) {
	// extract all character ids, corp ids and alliance ids to update the last seen timestamp
	await withSpan('server.local.update_last_seen', async (span) => {
		const characterIDs = characters.map((c) => c.id);
		const uniqueCorporationIDs = [...new Set(characters.map((c) => c.corporation_id))];
		const uniqueAllianceIDs = [...new Set(characters.map((c) => c.alliance_id))];

		span.setAttributes({
			characters: characterIDs.length,
			corporations: uniqueCorporationIDs.length,
			alliances: uniqueAllianceIDs.length
		});

		await updateCharactersLastSeen(characterIDs);
		await updateCorporationsLastSeen(uniqueCorporationIDs);
		await updateAlliancesLastSeen(uniqueAllianceIDs);
	});
}
