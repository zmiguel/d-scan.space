import { SvelteMap } from 'svelte/reactivity';
import { normalizeTicker } from './tickerStyles.js';

/**
 * @typedef {{ type: 'alliance' | 'corp' | 'pilot', ticker: string, id?: number }} Focus
 *   `ticker` of a pilot is their corporation's
 * @typedef {{ alliances: Map<string, string | null>, corps: Map<string, string | null> }} Highlights
 *   ticker whose colour a row takes (null: not highlighted), by alliance ticker / corp
 *   ticker. Pilots take the colour of their corporation.
 */

/** Pilots without an alliance share one row, whose ticker is normalizeTicker(null). */
export const allianceFocus = (ticker) => ({ type: 'alliance', ticker: normalizeTicker(ticker) });
export const corpFocus = (ticker) => ({ type: 'corp', ticker });
export const pilotFocus = (pilot) => ({
	type: 'pilot',
	id: pilot.id,
	ticker: pilot.corporation_ticker
});

const isSame = (a, b) => a?.type === b?.type && a?.ticker === b?.ticker && a?.id === b?.id;

/**
 * Highlight state of the Local tab. One alliance, corporation or pilot can be selected
 * (clicked) and one hovered. Each highlights related rows in its ticker's colour:
 * - an alliance: its corporations and their pilots,
 * - a corporation or pilot: the corporation, its alliance and its pilots.
 * Where the two overlap, the hovered one sets the colour.
 */
export class LocalHighlight {
	/** @type {Focus | null} */
	#selected = $state.raw(null);
	/** @type {Focus | null} */
	#hovered = null;
	#corps;
	/** @type {Highlights} */
	highlights = { alliances: new SvelteMap(), corps: new SvelteMap() };

	/** @param {() => any[]} corps corporations with `ticker` and `alliance_ticker` */
	constructor(corps) {
		this.#corps = corps;
	}

	#update() {
		for (const colours of Object.values(this.highlights)) {
			for (const ticker of colours.keys()) colours.set(ticker, null);
		}
		for (const focus of [this.#selected, this.#hovered]) {
			if (focus) this.#highlight(focus, this.highlights);
		}
	}

	/** @param {Focus} focus @param {Highlights} highlights */
	#highlight(focus, { alliances, corps }) {
		if (focus.type === 'alliance') {
			alliances.set(focus.ticker, focus.ticker);
			for (const corp of this.#corps()) {
				if (normalizeTicker(corp.alliance_ticker) === focus.ticker) {
					corps.set(corp.ticker, focus.ticker);
				}
			}
			return;
		}

		const corp = this.#corps().find((c) => c.ticker === focus.ticker);
		if (!corp) return;
		corps.set(corp.ticker, corp.ticker);
		alliances.set(normalizeTicker(corp.alliance_ticker), corp.ticker);
	}

	/** Selects the row, or deselects it when it is the selected one. @param {Focus} focus */
	toggle(focus) {
		this.#selected = isSame(this.#selected, focus) ? null : focus;
		if (this.#selected) this.#hovered = null;
		this.#update();
	}

	/** Hovering the selected row changes nothing. @param {Focus} focus */
	hover(focus) {
		this.#hovered = isSame(this.#selected, focus) ? null : focus;
		this.#update();
	}

	/** Ends the hover only if this row is still the hovered one. @param {Focus} focus */
	unhover(focus) {
		if (!isSame(this.#hovered, focus)) return;
		this.#hovered = null;
		this.#update();
	}

	/** @param {Focus} focus */
	isSelected(focus) {
		return isSame(this.#selected, focus);
	}

	/**
	 * Clears the state; call it for every new list of corporations. Gives every ticker an
	 * entry: a row that reads an existing key updates only when that key is set, while
	 * reading a missing key would update every row on every hover.
	 */
	reset() {
		this.#selected = null;
		this.#hovered = null;
		const { alliances, corps } = this.highlights;
		alliances.clear();
		corps.clear();
		for (const corp of this.#corps()) {
			alliances.set(normalizeTicker(corp.alliance_ticker), null);
			corps.set(corp.ticker, null);
		}
	}
}
