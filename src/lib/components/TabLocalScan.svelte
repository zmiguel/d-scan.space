<script>
	import { Avatar } from 'flowbite-svelte';
	import { untrack } from 'svelte';
	import { secStatusColor } from '$lib/utils/secStatus';
	import { asset } from '$app/paths';
	import {
		LocalHighlight,
		allianceFocus,
		corpFocus,
		pilotFocus
	} from '$lib/utils/localHighlight.svelte.js';
	import { tickerRowStyle } from '$lib/utils/tickerStyles';

	let { data, corps = [], pilots = [] } = $props();

	const highlight = new LocalHighlight(
		() => corps,
		() => pilots
	);

	// The page component is reused when navigating between scans: start each scan with
	// nothing selected.
	$effect(() => {
		data?.params?.scan;
		untrack(() => highlight.reset());
	});

	/** Attributes shared by the rows of all three columns. */
	const rowProps = (focus, ticker, highlightTicker) => ({
		class: [
			'ticker-hover flex items-center justify-between gap-2 rounded transition-colors',
			highlightTicker && 'ticker-highlight'
		],
		style: tickerRowStyle(ticker, highlightTicker),
		'aria-pressed': highlight.isSelected(focus),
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

<div class="relative grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-2">
	<div class="col-span-1">
		<h1 class="ms-2 text-base font-bold sm:text-xl">Alliances</h1>
		<div class="col-auto mt-2">
			{#each data.local?.alliances ?? [] as alliance (alliance.id)}
				{@const focus = allianceFocus(alliance.ticker)}
				<div
					data-alliance-ticker={focus.ticker}
					{...rowProps(focus, focus.ticker, highlight.highlights.alliances.get(focus.ticker))}
				>
					<div class="flex min-w-0 flex-1 items-center space-x-2 rtl:space-x-reverse">
						{#if alliance.ticker}
							<Avatar
								cornerStyle="rounded"
								src="https://images.evetech.net/alliances/{alliance.id}/logo?size=64"
							/>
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
										<a
											href={`https://zkillboard.com/alliance/${alliance.id}/`}
											target="_blank"
											rel="noopener"
											class="inline-flex shrink-0 align-middle"
											title="zKillBoard"
											onclick={(event) => event.stopPropagation()}
										>
											<img
												src={asset('/wreck.png')}
												alt="zKillBoard"
												class="h-4 w-4 opacity-80 transition-opacity hover:opacity-100"
											/>
										</a>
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
			{/each}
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
			{#each corps as corp (corp.id)}
				<div
					data-corp-ticker={corp.ticker}
					{...rowProps(
						corpFocus(corp.ticker),
						corp.ticker,
						highlight.highlights.corps.get(corp.ticker)
					)}
				>
					<div class="flex min-w-0 flex-1 items-center space-x-4 rtl:space-x-reverse">
						<Avatar
							cornerStyle="rounded"
							src="https://images.evetech.net/corporations/{corp.id}/logo?size=64"
						/>
						<div class="min-w-0 flex-1 font-medium dark:text-white">
							<div class="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
								<span class="shrink-0 whitespace-nowrap text-primary-700 dark:text-primary-400">
									{'<' + corp.ticker + '>'}
								</span>
								<span class="inline-block max-w-[12rem] truncate align-middle sm:max-w-[16rem]">
									{corp.name}
								</span>
								<a
									href={`https://zkillboard.com/corporation/${corp.id}/`}
									target="_blank"
									rel="noopener"
									class="inline-flex shrink-0 align-middle"
									title="zKillBoard"
									onclick={(event) => event.stopPropagation()}
								>
									<img
										src={asset('/wreck.png')}
										alt="zKillBoard"
										class="h-4 w-4 opacity-80 transition-opacity hover:opacity-100"
									/>
								</a>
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
			{/each}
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
			{#each pilots as pilot (pilot.id)}
				<div
					{...rowProps(
						pilotFocus(pilot.id),
						pilot.corporation_ticker,
						highlight.highlights.pilots.get(pilot.id)
					)}
				>
					<div class="flex min-w-0 flex-1 items-center space-x-4 rtl:space-x-reverse">
						<Avatar
							cornerStyle="rounded"
							src="https://images.evetech.net/characters/{pilot.id}/portrait?size=64"
						/>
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
								<a
									href={`https://zkillboard.com/character/${pilot.id}/`}
									target="_blank"
									rel="noopener"
									class="inline-flex shrink-0 align-middle"
									title="zKillBoard"
									onclick={(event) => event.stopPropagation()}
								>
									<img
										src={asset('/wreck.png')}
										alt="zKillBoard"
										class="h-4 w-4 opacity-80 transition-opacity hover:opacity-100"
									/>
								</a>
							</div>
							<div>
								{#if pilot.alliance_ticker}
									<span class="text-pink-600 dark:text-pink-400">[{pilot.alliance_ticker}]</span>
								{/if}
								<span class="text-primary-700 dark:text-primary-400">
									{'<' + pilot.corporation_ticker + '>'}
								</span>
							</div>
						</div>
					</div>
				</div>
			{/each}
		</div>
	</div>
</div>
