/**
 * Encrypted, expiring cookie values.
 *
 * The format is the one Auth.js used (a compact JWE, `dir` + `A256CBC-HS512`, key derived
 * from AUTH_SECRET and the cookie name), so sessions from before Auth.js was removed stay
 * valid. Changing the key derivation or the format signs everyone out.
 */
import {
	createCipheriv,
	createDecipheriv,
	createHmac,
	hkdfSync,
	randomBytes,
	timingSafeEqual
} from 'node:crypto';

const HEADER = Buffer.from('{"alg":"dir","enc":"A256CBC-HS512"}').toString('base64url');

const nowInSeconds = () => Math.floor(Date.now() / 1000);

/** @param {string} name cookie name; a value sealed for one cookie is invalid in another */
function deriveKeys(name) {
	const secret = process.env.AUTH_SECRET;
	if (!secret) throw new Error('AUTH_SECRET is not set');

	const info = `Auth.js Generated Encryption Key (${name})`;
	const key = Buffer.from(hkdfSync('sha256', secret, name, info, 64));
	return { macKey: key.subarray(0, 32), encryptionKey: key.subarray(32) };
}

/** Authentication tag of RFC 7518 section 5.2.2.1. */
function authenticate(macKey, header, iv, ciphertext) {
	const headerBits = Buffer.alloc(8);
	headerBits.writeBigUInt64BE(BigInt(header.length * 8));
	return createHmac('sha512', macKey)
		.update(header)
		.update(iv)
		.update(ciphertext)
		.update(headerBits)
		.digest()
		.subarray(0, 32);
}

/**
 * @param {string} name cookie name
 * @param {Record<string, unknown>} payload
 * @param {number} maxAge seconds until the value expires
 * @returns {string}
 */
export function seal(name, payload, maxAge) {
	const { macKey, encryptionKey } = deriveKeys(name);
	const iat = nowInSeconds();
	const iv = randomBytes(16);
	const cipher = createCipheriv('aes-256-cbc', encryptionKey, iv);
	const ciphertext = Buffer.concat([
		cipher.update(JSON.stringify({ ...payload, iat, exp: iat + maxAge })),
		cipher.final()
	]);
	const tag = authenticate(macKey, HEADER, iv, ciphertext);
	// The empty part is the encrypted key, which `dir` does not have.
	return [HEADER, '', ...[iv, ciphertext, tag].map((part) => part.toString('base64url'))].join('.');
}

/**
 * @param {string} name cookie name
 * @param {string | undefined} value
 * @returns {Record<string, any> | null} the payload; null when missing, forged or expired
 */
export function unseal(name, value) {
	if (!value) return null;
	const { macKey, encryptionKey } = deriveKeys(name);

	const [header, , ...parts] = value.split('.');
	const [iv, ciphertext, tag] = parts.map((part) => Buffer.from(part, 'base64url'));
	if (parts.length !== 3 || tag.length !== 32) return null;
	if (!timingSafeEqual(tag, authenticate(macKey, header, iv, ciphertext))) return null;

	const decipher = createDecipheriv('aes-256-cbc', encryptionKey, iv);
	const payload = JSON.parse(
		Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString()
	);
	return payload.exp > nowInSeconds() ? payload : null;
}
