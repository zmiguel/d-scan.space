import { SvelteMap } from 'svelte/reactivity';
import { normalizeTicker } from './tickerStyles.js';

/**
 * @typedef {{ type: 'alliance' | 'corp', ticker: string } | { type: 'pilot', id: number }} Focus
 * @typedef {{ alliances: Map<string, string>, corps: Map<string, string>, pilots: Map<number, string> }} Highlights
 *   ticker whose colour a highlighted row takes, by alliance ticker / corp ticker / pilot id
 */

/** Pilots without an alliance share one row, whose ticker is normalizeTicker(null). */
export const allianceFocus = (ticker) => ({ type: 'alliance', ticker: normalizeTicker(ticker) });
export const corpFocus = (ticker) => ({ type: 'corp', ticker });
export const pilotFocus = (id) => ({ type: 'pilot', id });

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
	#hovered = $state.raw(null);
	#corps;
	#pilots;
	#highlights = $derived.by(() => this.#resolve());

	/**
	 * @param {() => any[]} corps corporations with `ticker` and `alliance_ticker`
	 * @param {() => any[]} pilots pilots with `id`, `corporation_ticker` and `alliance_ticker`
	 */
	constructor(corps, pilots) {
		this.#corps = corps;
		this.#pilots = pilots;
	}

	/** @returns {Highlights} */
	get highlights() {
		return this.#highlights;
	}

	#resolve() {
		const highlights = {
			alliances: new SvelteMap(),
			corps: new SvelteMap(),
			pilots: new SvelteMap()
		};
		for (const focus of [this.#selected, this.#hovered]) {
			if (focus) this.#highlight(focus, highlights);
		}
		return highlights;
	}

	/** @param {Focus} focus @param {Highlights} highlights */
	#highlight(focus, { alliances, corps, pilots }) {
		if (focus.type === 'alliance') {
			const inAlliance = (row) => normalizeTicker(row.alliance_ticker) === focus.ticker;
			alliances.set(focus.ticker, focus.ticker);
			for (const corp of this.#corps().filter(inAlliance)) corps.set(corp.ticker, focus.ticker);
			for (const pilot of this.#pilots().filter(inAlliance)) pilots.set(pilot.id, focus.ticker);
			return;
		}

		const ticker =
			focus.type === 'corp'
				? focus.ticker
				: this.#pilots().find((pilot) => pilot.id === focus.id)?.corporation_ticker;
		const corp = this.#corps().find((c) => c.ticker === ticker);
		if (!corp) return;
		corps.set(ticker, ticker);
		alliances.set(normalizeTicker(corp.alliance_ticker), ticker);
		for (const pilot of this.#pilots()) {
			if (pilot.corporation_ticker === ticker) pilots.set(pilot.id, ticker);
		}
	}

	/** Selects the row, or deselects it when it is the selected one. @param {Focus} focus */
	toggle(focus) {
		this.#selected = isSame(this.#selected, focus) ? null : focus;
		if (this.#selected) this.#hovered = null;
	}

	/** Hovering the selected row changes nothing. @param {Focus} focus */
	hover(focus) {
		this.#hovered = isSame(this.#selected, focus) ? null : focus;
	}

	/** Ends the hover only if this row is still the hovered one. @param {Focus} focus */
	unhover(focus) {
		if (isSame(this.#hovered, focus)) this.#hovered = null;
	}

	/** @param {Focus} focus */
	isSelected(focus) {
		return isSame(this.#selected, focus);
	}

	reset() {
		this.#selected = null;
		this.#hovered = null;
	}
}
