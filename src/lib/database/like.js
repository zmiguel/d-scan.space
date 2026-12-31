/** Escapes LIKE/ILIKE wildcards so user input only ever matches literally. */
export function escapeLikePattern(value) {
	return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}
