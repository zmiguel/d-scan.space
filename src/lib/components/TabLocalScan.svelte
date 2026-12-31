<script>
	import { untrack } from 'svelte';
	import { secStatusColor } from '#lib/utils/secStatus.js';
	import { asset } from '$app/paths';
	import {
		LocalHighlight,
		allianceFocus,
		corpFocus,
		pilotFocus
	} from '#lib/utils/localHighlight.svelte.js';
	import { tickerRowStyle } from '#lib/utils/tickerStyles.js';

	let { data, corps = [], pilots = [] } = $props();

	const highlight = new LocalHighlight(() => corps);

	// The page component is reused when navigating between scans: start each scan with
	// nothing selected. `pre`: the rows have to find their ticker in the highlights.
	$effect.pre(() => {
		data?.params?.scan;
		untrack(() => highlight.reset());
	});

	const CHUNK_SIZE = 50;
	const chunk = (rows) =>
		Array.from({ length: Math.ceil(rows.length / CHUNK_SIZE) }, (_, i) =>
			rows.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
		);

	/**
	 * Attributes shared by the rows of all three columns. `highlightTicker` and `selected`
	 * have to come from an `{@const}`, so that a row updates only when its own value changes.
	 */
	const rowProps = (focus, ticker, highlightTicker, selected) => ({
		class: [
			'ticker-hover flex items-center justify-between gap-2 rounded',
			highlightTicker && 'ticker-highlight'
		],
		style: tickerRowStyle(ticker, highlightTicker),
		'aria-pressed': selected,
		role: 'button',
		tabindex: 0,
		onclick: () => highlight.toggle(focus),
		onkeydown: (event) => {
			if (event.key !== 'Enter' && event.key !== ' ') return;
			event.preventDefault();
			highlight.toggle(focus);
		},
		onmouseenter: () => highlight.hover(focus),
		onmouseleave: () => highlight.unhover(focus)
	});
</script>

<!-- Plain elements instead of components: there is one per row, and scans have thousands. -->
{#snippet logo(kind, id, image)}
	<img
		loading="lazy"
		alt=""
		src="https://images.evetech.net/{kind}/{id}/{image}?size=64"
		class="h-10 w-10 rounded-sm bg-gray-100 dark:bg-gray-600"
	/>
{/snippet}

{#snippet zkillLink(kind, id)}
	<!-- The icon is a background: an <img> per row makes scrolling long lists slow. -->
	<a
		href={`https://zkillboard.com/${kind}/${id}/`}
		target="_blank"
		rel="noopener"
		class="inline-flex h-4 w-4 shrink-0 bg-(image:--zkill-icon) bg-contain align-middle opacity-80 transition-opacity hover:opacity-100"
		title="zKillBoard"
		onclick={(event) => event.stopPropagation()}
	></a>
{/snippet}

<!-- The browser skips layout and paint of off-screen chunks. Unlike in a virtual list, every
     row stays in the page: find-in-page and Tab still reach them. Rows are keyed by object,
     not id: old scans can list a corporation in two alliances. -->
{#snippet list(rows, row)}
	{#each chunk(rows) as chunkRows, index (index)}
		<div class="row-chunk" style:--rows={chunkRows.length}>
			{#each chunkRows as item (item)}
				{@render row(item)}
			{/each}
		</div>
	{/each}
{/snippet}

<div
	class="relative grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-2"
	style:--zkill-icon="url({asset('wreck.png')})"
>
	<div class="col-span-1">
		<h1 class="ms-2 text-base font-bold sm:text-xl">Alliances</h1>
		<div class="col-auto mt-2">
			{#snippet allianceRow(alliance)}
				{@const focus = allianceFocus(alliance.ticker)}
				{@const highlightTicker = highlight.highlights.alliances.get(focus.ticker)}
				{@const selected = highlight.isSelected(focus)}
				<div
					data-alliance-ticker={focus.ticker}
					{...rowProps(focus, focus.ticker, highlightTicker, selected)}
				>
					<div class="flex min-w-0 flex-1 items-center space-x-2 rtl:space-x-reverse">
						{#if alliance.ticker}
							{@render logo('alliances', alliance.id, 'logo')}
						{/if}
						<div class="min-w-0 flex-1 font-medium dark:text-white">
							<div class="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
								{#if alliance.ticker}
									<span class="shrink-0 whitespace-nowrap text-pink-600 dark:text-pink-400">
										[{alliance.ticker}]
									</span>
									<span class="inline-block max-w-[12rem] truncate align-middle sm:max-w-[16rem]">
										{alliance.name}
									</span>
									{#if alliance.id}
										{@render zkillLink('alliance', alliance.id)}
									{/if}
								{:else}
									<span class="italic">No Alliance</span>
								{/if}
							</div>
							<div class="text-primary-700 dark:text-primary-400">
								{alliance.corporation_count} Corporations
							</div>
						</div>
					</div>
					<div class="me-2 shrink-0 text-amber-600 dark:text-amber-400">
						{alliance.character_count}
					</div>
				</div>
			{/snippet}
			{@render list(data.local?.alliances ?? [], allianceRow)}
		</div>
	</div>
	<div
		class="pointer-events-none absolute top-0 bottom-0 hidden w-0.5 bg-gray-600 sm:block"
		style="left: calc(33.333% - 0.15rem);"
		aria-hidden="true"
	></div>
	<div class="col-span-1 sm:hidden">
		<hr class="my-3 border-t-2 border-gray-500 dark:border-gray-500" />
	</div>
	<div class="col-span-1 px-0 sm:px-1">
		<h1 class="ms-2 text-base font-bold sm:text-xl">Corporations</h1>
		<div class="col-auto mt-2">
			{#snippet corpRow(corp)}
				{@const focus = corpFocus(corp)}
				{@const highlightTicker = highlight.highlights.corps.get(corp)}
				{@const selected = highlight.isSelected(focus)}
				<div
					data-corp-ticker={corp.ticker}
					{...rowProps(focus, corp.ticker, highlightTicker, selected)}
				>
					<div class="flex min-w-0 flex-1 items-center space-x-4 rtl:space-x-reverse">
						{@render logo('corporations', corp.id, 'logo')}
						<div class="min-w-0 flex-1 font-medium dark:text-white">
							<div class="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
								<span class="shrink-0 whitespace-nowrap text-primary-700 dark:text-primary-400">
									{'<' + corp.ticker + '>'}
								</span>
								<span class="inline-block max-w-[12rem] truncate align-middle sm:max-w-[16rem]">
									{corp.name}
								</span>
								{@render zkillLink('corporation', corp.id)}
							</div>
							{#if corp.alliance_ticker}
								<div class="text-pink-600 dark:text-pink-400">
									[{corp.alliance_ticker}]
								</div>
							{/if}
						</div>
					</div>
					<div class="me-2 shrink-0 text-amber-600 dark:text-amber-400">
						{corp.character_count}
					</div>
				</div>
			{/snippet}
			{@render list(corps, corpRow)}
		</div>
	</div>
	<div
		class="pointer-events-none absolute top-0 bottom-0 hidden w-0.5 bg-gray-600 sm:block"
		style="left: calc(66.666%);"
		aria-hidden="true"
	></div>
	<div class="col-span-1 sm:hidden">
		<hr class="my-3 border-t-2 border-gray-500 dark:border-gray-500" />
	</div>
	<div class="col-span-1 pl-0 sm:pl-1">
		<h1 class="ms-2 text-base font-bold sm:text-xl">Pilots</h1>
		<div class="col-auto mt-2">
			{#snippet pilotRow(pilot)}
				{@const focus = pilotFocus(pilot)}
				{@const highlightTicker = highlight.highlights.corps.get(pilot.corporation)}
				{@const selected = highlight.isSelected(focus)}
				<div {...rowProps(focus, pilot.corporation.ticker, highlightTicker, selected)}>
					<div class="flex min-w-0 flex-1 items-center space-x-4 rtl:space-x-reverse">
						{@render logo('characters', pilot.id, 'portrait')}
						<div class="min-w-0 flex-1 font-medium dark:text-white">
							<div class="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
								<span class="inline-block max-w-[12rem] truncate align-middle sm:max-w-[16rem]">
									{pilot.name}
								</span>
								<span
									class="shrink-0 whitespace-nowrap"
									style:color={secStatusColor(pilot.sec_status)}
								>
									{pilot.sec_status.toFixed(3)}
								</span>
								{@render zkillLink('character', pilot.id)}
							</div>
							<div>
								{#if pilot.alliance_ticker}
									<span class="text-pink-600 dark:text-pink-400">[{pilot.alliance_ticker}]</span>
								{/if}
								<span class="text-primary-700 dark:text-primary-400">
									{'<' + pilot.corporation.ticker + '>'}
								</span>
							</div>
						</div>
					</div>
				</div>
			{/snippet}
			{@render list(pilots, pilotRow)}
		</div>
	</div>
</div>
