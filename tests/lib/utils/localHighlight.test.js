import { beforeEach, describe, expect, it } from 'vitest';
import {
	LocalHighlight,
	allianceFocus,
	corpFocus,
	pilotFocus
} from '../../../src/lib/utils/localHighlight.svelte.js';

const c1 = { id: 1, ticker: 'C1', alliance_ticker: 'ALLY' };
const c2 = { id: 2, ticker: 'C2', alliance_ticker: 'ALLY' };
const solo = { id: 3, ticker: 'SOLO', alliance_ticker: null };

/** The highlighted rows as plain objects, corporations by `alliance/id`. */
const shown = ({ highlights }) => {
	const colours = (map, key) =>
		Object.fromEntries(
			[...map].filter(([, colour]) => colour !== null).map(([row, colour]) => [key(row), colour])
		);
	return {
		alliances: colours(highlights.alliances, (ticker) => ticker),
		corps: colours(highlights.corps, (corp) => `${corp.alliance_ticker}/${corp.id}`)
	};
};
const nothing = { alliances: {}, corps: {} };
const c1Context = { alliances: { ALLY: 'C1' }, corps: { 'ALLY/1': 'C1' } };

describe('LocalHighlight', () => {
	let highlight;
	beforeEach(() => {
		highlight = new LocalHighlight(() => [c1, c2, solo]);
	});

	it.each([
		[
			'an alliance: its corporations',
			allianceFocus('ALLY'),
			{ alliances: { ALLY: 'ALLY' }, corps: { 'ALLY/1': 'ALLY', 'ALLY/2': 'ALLY' } }
		],
		[
			'the row of pilots without an alliance',
			allianceFocus(null),
			{ alliances: { none: 'none' }, corps: { 'null/3': 'none' } }
		],
		['a corporation: its alliance', corpFocus(c1), c1Context],
		[
			'a pilot: the context of their corporation',
			pilotFocus({ id: 2, corporation: c1 }),
			c1Context
		],
		['an unknown corporation: nothing', corpFocus({ id: 9, ticker: 'GONE' }), nothing]
	])('highlights %s', (_label, focus, expected) => {
		highlight.hover(focus);
		expect(shown(highlight)).toEqual(expected);

		highlight.reset();
		highlight.toggle(focus);
		expect(shown(highlight)).toEqual(expected);
	});

	it('keeps one selection, which a second click removes', () => {
		highlight.toggle(corpFocus(c1));
		highlight.toggle(corpFocus(solo));

		expect(highlight.isSelected(corpFocus(c1))).toBe(false);
		expect(highlight.isSelected(corpFocus(solo))).toBe(true);
		expect(highlight.isSelected(allianceFocus('SOLO'))).toBe(false);

		highlight.toggle(corpFocus(solo));
		expect(shown(highlight)).toEqual(nothing);
	});

	it('shows the hovered context on top of the selected one', () => {
		highlight.toggle(allianceFocus('ALLY'));
		highlight.hover(corpFocus(c1));

		expect(shown(highlight)).toEqual({
			alliances: { ALLY: 'C1' },
			corps: { 'ALLY/1': 'C1', 'ALLY/2': 'ALLY' }
		});
	});

	it('ends a hover only for the row that is hovered', () => {
		highlight.hover(corpFocus(c1));
		highlight.unhover(corpFocus(c2));
		expect(shown(highlight)).toEqual(c1Context);

		highlight.unhover(corpFocus(c1));
		expect(shown(highlight)).toEqual(nothing);
	});

	it('tells corporations with the same ticker apart', () => {
		const other = { id: 4, ticker: 'C1', alliance_ticker: 'OTHER' };
		highlight = new LocalHighlight(() => [c1, other]);

		highlight.hover(allianceFocus('OTHER'));
		expect(shown(highlight)).toEqual({
			alliances: { OTHER: 'OTHER' },
			corps: { 'OTHER/4': 'OTHER' }
		});

		highlight.hover(corpFocus(c1));
		expect(shown(highlight)).toEqual(c1Context);
	});

	it('handles a corporation listed in two alliances', () => {
		const stale = { ...c1, alliance_ticker: 'OLD' };
		highlight = new LocalHighlight(() => [c1, stale]);

		highlight.hover(allianceFocus('OLD'));
		expect(shown(highlight)).toEqual({ alliances: { OLD: 'OLD' }, corps: { 'OLD/1': 'OLD' } });

		highlight.hover(corpFocus(stale));
		expect(shown(highlight)).toEqual({
			alliances: { ALLY: 'C1', OLD: 'C1' },
			corps: { 'ALLY/1': 'C1', 'OLD/1': 'C1' }
		});
	});
});
