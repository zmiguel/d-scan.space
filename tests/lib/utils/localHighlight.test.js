import { beforeEach, describe, expect, it } from 'vitest';
import {
	LocalHighlight,
	allianceFocus,
	corpFocus,
	pilotFocus
} from '../../../src/lib/utils/localHighlight.svelte.js';

const corps = [
	{ ticker: 'C1', alliance_ticker: 'ALLY' },
	{ ticker: 'C2', alliance_ticker: 'ALLY' },
	{ ticker: 'SOLO', alliance_ticker: null }
];

/** The highlighted tickers as plain objects, to compare with toEqual. */
const shown = ({ highlights }) =>
	Object.fromEntries(
		Object.entries(highlights).map(([key, map]) => [
			key,
			Object.fromEntries([...map].filter(([, colour]) => colour !== null))
		])
	);
const nothing = { alliances: {}, corps: {} };
const c1Context = { alliances: { ALLY: 'C1' }, corps: { C1: 'C1' } };

describe('LocalHighlight', () => {
	let highlight;
	beforeEach(() => {
		highlight = new LocalHighlight(() => corps);
	});

	it.each([
		[
			'an alliance: its corporations',
			allianceFocus('ALLY'),
			{ alliances: { ALLY: 'ALLY' }, corps: { C1: 'ALLY', C2: 'ALLY' } }
		],
		[
			'the row of pilots without an alliance',
			allianceFocus(null),
			{ alliances: { none: 'none' }, corps: { SOLO: 'none' } }
		],
		['a corporation: its alliance', corpFocus('C1'), c1Context],
		[
			'a pilot: the context of their corporation',
			pilotFocus({ id: 2, corporation_ticker: 'C1' }),
			c1Context
		],
		['an unknown corporation: nothing', corpFocus('GONE'), nothing]
	])('highlights %s', (_label, focus, expected) => {
		highlight.hover(focus);
		expect(shown(highlight)).toEqual(expected);

		highlight.reset();
		highlight.toggle(focus);
		expect(shown(highlight)).toEqual(expected);
	});

	it('keeps one selection, which a second click removes', () => {
		highlight.toggle(corpFocus('C1'));
		highlight.toggle(corpFocus('SOLO'));

		expect(highlight.isSelected(corpFocus('C1'))).toBe(false);
		expect(highlight.isSelected(corpFocus('SOLO'))).toBe(true);
		expect(highlight.isSelected(allianceFocus('SOLO'))).toBe(false);

		highlight.toggle(corpFocus('SOLO'));
		expect(shown(highlight)).toEqual(nothing);
	});

	it('shows the hovered context on top of the selected one', () => {
		highlight.toggle(allianceFocus('ALLY'));
		highlight.hover(corpFocus('C1'));

		expect(shown(highlight)).toEqual({
			alliances: { ALLY: 'C1' },
			corps: { C1: 'C1', C2: 'ALLY' }
		});
	});

	it('ends a hover only for the row that is hovered', () => {
		highlight.hover(corpFocus('C1'));
		highlight.unhover(corpFocus('C2'));
		expect(shown(highlight)).toEqual(c1Context);

		highlight.unhover(corpFocus('C1'));
		expect(shown(highlight)).toEqual(nothing);
	});
});
