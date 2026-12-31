/**
 * DB helpers for users and their linked EVE Online characters
 * (`auth.account` rows with provider `eveonline`, keyed by CharacterID).
 */
import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from './client.js';
import { authAccounts, authUsers } from './schema.js';

export const EVE_PROVIDER = 'eveonline';

/**
 * @param {unknown} value
 * @returns {number | null} positive integer character id, or null
 */
export function parseCharacterId(value) {
	const id = Number(value);
	return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * @param {number | null} characterId
 * @param {number} [size]
 * @returns {string | null}
 */
export function characterImage(characterId, size = 128) {
	return characterId ? `https://image.eveonline.com/Character/${characterId}_${size}.jpg` : null;
}

function eveAccountWhere(characterId) {
	return and(
		eq(authAccounts.provider, EVE_PROVIDER),
		eq(authAccounts.providerAccountId, String(characterId))
	);
}

/**
 * Linked account for a character, regardless of which user owns it.
 * @param {number} characterId
 * @returns {Promise<{ userId: string, ownerHash: string | null } | null>}
 */
export async function getEveAccount(characterId) {
	const [row] = await db
		.select({ userId: authAccounts.userId, ownerHash: authAccounts.character_owner_hash })
		.from(authAccounts)
		.where(eveAccountWhere(characterId))
		.limit(1);
	return row ?? null;
}

/**
 * Records the owner hash of an already linked character.
 * @param {number} characterId
 * @param {string} ownerHash
 */
export async function setEveAccountOwnerHash(characterId, ownerHash) {
	await db
		.update(authAccounts)
		.set({ character_owner_hash: ownerHash })
		.where(eveAccountWhere(characterId));
}

/**
 * Session of a user: profile and linked characters. All of it is sent to the browser.
 * @param {string} userId
 * @param {unknown} signInCharacterId main character of users that have none stored
 * @returns {Promise<{
 *   user: { id: string, name: string | null, image: string | null },
 *   eve: {
 *     characterName: string | null,
 *     linkedCharacters: { characterId: number, name: string, image: string, isPrimary: boolean }[]
 *   }
 * } | null>} null when the user does not exist
 */
export async function getUserSession(userId, signInCharacterId) {
	const [user] = await db
		.select({
			name: authUsers.name,
			image: authUsers.image,
			primaryCharacterId: authUsers.primary_character_id
		})
		.from(authUsers)
		.where(eq(authUsers.id, userId))
		.limit(1);
	if (!user) return null;

	const accounts = await db
		.select({
			providerAccountId: authAccounts.providerAccountId,
			name: authAccounts.character_name,
			image: authAccounts.character_image
		})
		.from(authAccounts)
		.where(and(eq(authAccounts.userId, userId), eq(authAccounts.provider, EVE_PROVIDER)));

	const primaryCharacterId = user.primaryCharacterId ?? parseCharacterId(signInCharacterId);
	const linkedCharacters = accounts.map((account) => {
		const characterId = Number(account.providerAccountId);
		return {
			characterId,
			name: account.name ?? `Character ${characterId}`,
			image: account.image ?? characterImage(characterId),
			isPrimary: characterId === primaryCharacterId
		};
	});
	const primary = linkedCharacters.find((character) => character.isPrimary);
	const name = user.name ?? primary?.name ?? null;

	return {
		user: { id: userId, name, image: user.image ?? primary?.image ?? null },
		eve: { characterName: name, linkedCharacters }
	};
}

/**
 * Links a character that just signed in to the current user, or to a new user when nobody
 * is signed in, and refreshes its name, portrait and owner hash.
 *
 * @param {{ CharacterID: number, CharacterName: string, CharacterOwnerHash: string }} profile
 * @param {string} [currentUserId] user already signed in in this browser
 * @returns {Promise<string | null>} the character's user; null when it is linked to another
 *   user than the current one
 */
export async function linkCharacter(profile, currentUserId) {
	const characterId = profile.CharacterID;
	const name = profile.CharacterName;
	const image = characterImage(characterId);
	const character = {
		character_name: name,
		character_image: image,
		character_owner_hash: profile.CharacterOwnerHash
	};
	const main = { primary_character_id: characterId, name, image };

	return db.transaction(async (tx) => {
		const [account] = await tx
			.select({ userId: authAccounts.userId })
			.from(authAccounts)
			.where(eveAccountWhere(characterId))
			.limit(1);
		if (account && currentUserId && account.userId !== currentUserId) return null;

		const existingUserId = account?.userId ?? currentUserId;
		const userId = existingUserId ?? randomUUID();
		if (existingUserId) {
			await tx
				.update(authUsers)
				.set(main)
				.where(and(eq(authUsers.id, userId), isNull(authUsers.primary_character_id)));
		} else {
			await tx.insert(authUsers).values({ id: userId, ...main });
		}

		if (account) {
			await tx.update(authAccounts).set(character).where(eveAccountWhere(characterId));
		} else {
			await tx.insert(authAccounts).values({
				userId,
				type: 'oauth',
				provider: EVE_PROVIDER,
				providerAccountId: String(characterId),
				...character
			});
		}
		return userId;
	});
}

/**
 * Unlinks a character that now belongs to a different EVE account (it was sold or
 * transferred). The previous D-Scan Space user keeps its scans and other characters;
 * if the removed character was its primary, another linked character is promoted.
 *
 * @param {number} characterId
 * @returns {Promise<string | null>} id of the user the character was detached from
 */
export async function detachTransferredCharacter(characterId) {
	return db.transaction(async (tx) => {
		const [removed] = await tx
			.delete(authAccounts)
			.where(eveAccountWhere(characterId))
			.returning({ userId: authAccounts.userId });

		if (!removed) {
			return null;
		}

		const [user] = await tx
			.select({ primaryCharacterId: authUsers.primary_character_id })
			.from(authUsers)
			.where(eq(authUsers.id, removed.userId))
			.limit(1);

		if (user?.primaryCharacterId === characterId) {
			const [replacement] = await tx
				.select({
					providerAccountId: authAccounts.providerAccountId,
					characterName: authAccounts.character_name,
					characterImage: authAccounts.character_image
				})
				.from(authAccounts)
				.where(
					and(eq(authAccounts.userId, removed.userId), eq(authAccounts.provider, EVE_PROVIDER))
				)
				.limit(1);

			const replacementId = parseCharacterId(replacement?.providerAccountId);
			await tx
				.update(authUsers)
				.set(
					replacementId
						? {
								primary_character_id: replacementId,
								name: replacement.characterName ?? `Character ${replacementId}`,
								image: replacement.characterImage ?? characterImage(replacementId)
							}
						: { primary_character_id: null }
				)
				.where(eq(authUsers.id, removed.userId));
		}

		return removed.userId;
	});
}
