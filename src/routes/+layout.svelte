<script>
	import '../app.css';
	import { page } from '$app/state';
	import { asset } from '$app/paths';
	import { syncRybbitIdentity } from '$lib/utils/rybbit.js';
	import {
		Navbar,
		NavBrand,
		NavLi,
		NavUl,
		NavHamburger,
		FooterBrand,
		Badge,
		Avatar,
		Dropdown,
		DropdownItem,
		DropdownGroup
	} from 'flowbite-svelte';
	import { Footer, FooterLink, FooterLinkGroup } from 'flowbite-svelte';
	import { DarkMode } from 'flowbite-svelte';
	let { children, data } = $props();
	const activeUrl = $derived(page.url.pathname);
	let userMenuOpen = $state(false);
	let loginMenuOpen = $state(false);
	let changeMainOpen = $state(false);

	$effect(() => {
		if (!userMenuOpen) {
			changeMainOpen = false;
		}
	});

	$effect(() => {
		if (typeof window === 'undefined') {
			return;
		}

		syncRybbitIdentity(window.rybbit, data?.session);
	});

	function submitLogout() {
		document.getElementById('logout-form')?.requestSubmit();
	}

	function submitAddCharacter() {
		document.getElementById('add-character-form')?.requestSubmit();
	}

	function submitSwitchMain(characterId) {
		const characterIdInput = document.getElementById('switch-main-character-id');
		if (characterIdInput) {
			characterIdInput.value = String(characterId);
		}
		document.getElementById('switch-main-form')?.requestSubmit();
	}

	/**
	 * Flowbite's Popper opens on focus and toggles on mousedown, but ignores keyboard clicks.
	 * Enter/Space on a button fire a click with `detail === 0`; use that to (re)open the menu,
	 * e.g. after it was closed with Escape while the trigger kept focus.
	 * @param {MouseEvent} event
	 */
	function isKeyboardClick(event) {
		return event.detail === 0;
	}
</script>

<div class="relative px-2 sm:px-8">
	<Navbar
		class="fixed start-0 top-0 z-20 w-full border-b bg-gray-100 px-2 py-0 sm:px-4 dark:bg-gray-900"
	>
		<NavBrand href="/">
			<svg
				xmlns="http://www.w3.org/2000/svg"
				xml:space="preserve"
				viewBox="0 0 256 256"
				class="me-3 h-6 sm:h-9 dark:fill-white"
			>
				<path
					d="M119.2 10.2c-15.1 1.3-29.1 5.1-42.2 11.4C63.9 28 55.5 34 44.8 44.7 34 55.4 28 63.8 21.7 76.9 4.2 113.2 6.5 156.3 28 190.5c4.5 7.1 9.1 12.9 15.4 19.5 10.2 10.4 19.5 17.3 32.1 23.5 40.4 20.1 87.5 15.7 123.9-11.6 5.5-4.1 15.6-13.9 20.1-19.5 10.5-13 18.8-29.5 22.8-45.4 6.9-27.6 4-55.5-8.5-80.9-6.4-13.1-13.1-22.4-23.8-32.8C192 25.8 170.1 15 144.6 11c-4.7-.6-20.9-1.2-25.4-.8zm17.1 9.6c16.8.8 36.4 7.5 51.4 17.6 26.8 17.9 43.8 45 48 77 .9 6.6.9 20.6 0 27.3-3.2 24.2-13.5 45.2-30.6 62.5-17.3 17.5-38.8 28.1-63.5 31.4-6.6.9-20.6.9-27.2 0-48.2-6.4-85.6-42.6-93.6-90.4-1.6-9.5-1.6-25 0-34.6 7.7-46.3 43.5-82.1 89.9-89.9 4.8-.8 15.1-1.5 18.7-1.3 1.1.1 4.2.3 6.9.4z"
				/>
				<path
					d="M123.7 26.3c-.2.2-.3 6.7-.3 14.5V55l-3.4.3c-10.3.9-23.1 5.5-32.1 11.5-3.8 2.6-3.9 2.6-5.9 2.1-4.1-1.1-8.4.4-11.5 3.9-2.7 3-3.5 7-2.4 10.8.4 1.5.3 1.9-1.9 5.3-5.9 9.1-11 24.3-11 32.6v1.8l-14.4.1-14.4.1v8.8l14.3.1 14.3.1.3 3.4c.9 11 6.1 24.6 13.1 34.4 4 5.6 11.6 13.2 17.2 17.2 9.7 6.9 23.5 12.2 34.2 13l3.6.3.1 14.3.1 14.3h8.8l.1-14.3.1-14.3 3.6-.3c9.5-.8 22.5-5.3 30.9-10.9l3-1.9 2.4 1.1c1.9.8 3.2 1.1 6.5 1.1 3.8 0 4.5-.1 7.2-1.5 3.5-1.8 6-4.2 7.7-7.9 1-2.2 1.2-3.2 1.2-6.7 0-3.7-.2-4.4-1.5-7.1l-1.5-3 2-4.3c3.5-7.5 6-16.5 6.6-23.1l.3-3.6 14.3-.1 14.3-.1v-8.8l-14.3-.1-14.3-.1-.3-3.6c-.6-6.6-3.1-15.6-6.5-22.9l-1.9-4.2 11.7-6.4c6.4-3.5 11.7-6.6 11.7-6.9 0-1-7.2-11.5-10.7-15.7-6.8-8-13.6-14-22.3-19.7-4.9-3.2-15.1-8.7-16.2-8.7-.2 0-2.6 5.6-5.4 12.5-2.8 6.9-5.1 12.4-5.1 12.4s-1.9-.6-4.1-1.4c-5.2-1.8-11.2-3.1-15.7-3.5l-3.5-.3-.1-14.3-.1-14.3-4.1-.1c-2.5-.3-4.5-.3-4.7-.1zm-.3 53v17.3l-1.2.3c-6.7 1.5-11.4 4.1-16.3 8.9-4.9 4.8-7.5 9.6-8.9 16.2-.3 1.2-.4 1.3-3.2 1.3-2.8 0-2.9-.1-3.9-1.6-4.1-6.3-14-6.5-18.3-.4l-1.4 2h-8l.2-2.2c1-9.5 5.5-22.3 10.4-29.2.8-1.2.9-1.2 2.4-.6 3.8 1.6 9.9.2 12.8-2.9 2.9-3.1 3.9-8.3 2.4-12.4-.8-2.2-.8-2.2 5.5-5.7 7.2-4 15.6-6.8 23.5-7.8 1.8-.2 3.4-.4 3.6-.5.2 0 .4 7.8.4 17.3zm17-16.1c5.9 1.1 12.6 3.4 12.3 4.3-.2.8-12.4 30.6-12.6 30.9-.1.1-1.2-.1-2.6-.5-1.3-.4-2.9-.9-3.6-1l-1.3-.3V62l2 .3c1 .1 3.7.5 5.8.9zm50.2 44.4c1.3 4 2.4 9.3 2.9 13.8l.2 2h-34.4l-.3-1.3c-.5-2.4-1.7-5.9-2.5-7.6l-.9-1.7 2.9-1.6c1.6-.9 8.3-4.6 15.1-8.3l12.2-6.7 1.7 3.5c1 2 2.4 5.5 3.1 7.9zm-67.2 2.5v6.1l-2.3 1.4c-1.4.9-2.7 2.2-3.5 3.5l-1.2 2.1h-12.3l.7-2.4c2.1-7.2 8.1-13.4 15.4-15.9 1.7-.6 3-1.1 3.1-1.1 0 .2.1 2.9.1 6.3zm13.6-4.7c.1.2-3.8 10.1-4.2 3610.5-.1.1-.2-2.5-.2-5.9v-6l2.1.6c1.2.4 2.2.7 2.3.8zm13.3 13c.4 1.1 1 2.7 1.2 3.5l.4 1.5-6.3-.1c-8-.2-8.1-.6-1.5-4.1 2.7-1.5 5-2.7 5.1-2.7.2-.1.7.8 1.1 1.9zm-78.7 16.2c4.4 6.1 14.2 5.9 18.2-.5 1-1.5 1.1-1.6 3.9-1.6s2.9 0 3.2 1.2c1.5 6.7 4.1 11.4 8.9 16.3 4.8 4.9 9.6 7.5 16.3 8.9l1.2.3v34.6l-1-.2c-.6-.1-2.3-.4-3.8-.5-1.5-.2-4.7-.8-7-1.4-20.9-5.4-37.7-20.5-45.3-40.9-1.7-4.6-3.4-11.5-3.8-16.2l-.2-2.2h8.1l1.3 2.2zm46.1.2c.9 1.4 2.2 2.7 3.5 3.5l2.1 1.2v12.2l-1.7-.5c-7.7-2-14.7-8.9-16.9-16.4l-.7-2.4h12.2l1.5 2.4zm33.7-.5c-2.1 7.9-9.2 15-17.1 17.1l-1.8.5v-12.2l2.3-1.4c1.4-.9 2.7-2.2 3.5-3.5l1.2-2.1h12.2l-.3 1.6zm42.2.2c-.8 7.4-2.9 14.9-5.9 21.3l-1.6 3.5-1.8-.8c-2.6-1.1-8-1-11.3.3-3.6 1.4-6.9 4.5-8.8 8.2-1.3 2.6-1.5 3.5-1.5 6.8 0 2.9.2 4.2 1 6 .6 1.2 1 2.4 1 2.6 0 .6-7.1 4.6-11.1 6.3-6 2.5-11.4 3.9-19.4 5l-1.8.2v-34.5l1.3-.3c6.6-1.5 11.4-4.1 16.2-8.9 4.9-4.8 7.5-9.6 8.9-16.3l.3-1.2h34.4l.1 1.8z"
				/>
			</svg>
			<span
				class="self-center text-xl font-semibold whitespace-nowrap text-gray-900 dark:text-white"
			>
				D-Scan Space!
			</span>
			<Badge class="ms-2 hidden sm:inline-flex" color="primary" size="sm">Beta</Badge>
		</NavBrand>
		<NavHamburger />
		<NavUl {activeUrl} classes={{ ul: 'md:space-x-8' }}>
			<NavLi class="p-0 md:p-0" href="/">Home</NavLi>
			<NavLi class="p-0 md:p-0" href="/scans">Scans</NavLi>
			<NavLi class="p-0 md:p-0" href="/stats">Stats</NavLi>
			<NavLi class="p-0 md:p-0" href="/about">About</NavLi>
			{#if data?.session?.user}
				<li>
					<form id="add-character-form" method="POST" action="/signin" class="hidden">
						<input type="hidden" name="providerId" value="eveonline" />
						<input type="hidden" name="redirectTo" value={page.url.pathname} />
					</form>
					<form id="logout-form" method="POST" action="/signout" class="hidden">
						<input type="hidden" name="redirectTo" value={page.url.pathname} />
					</form>
					<form id="switch-main-form" method="POST" action="/switch-main" class="hidden">
						<input id="switch-main-character-id" type="hidden" name="characterId" />
						<input type="hidden" name="redirectTo" value={page.url.pathname} />
					</form>
					<button
						id="eve-user-trigger"
						type="button"
						aria-haspopup="menu"
						aria-expanded={userMenuOpen}
						onclick={(event) => {
							if (isKeyboardClick(event)) userMenuOpen = true;
						}}
						class="flex cursor-pointer items-center gap-1.5 rounded-sm text-gray-500 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
					>
						<Avatar
							src={data.session.user.image}
							alt={data.session.user.name}
							rounded
							size="xs"
							class="h-5 w-5 shrink-0"
						/>
						<span class="max-w-24 truncate text-sm">{data.session.user.name}</span>
					</button>
					<Dropdown triggeredBy="#eve-user-trigger" bind:isOpen={userMenuOpen} class="z-30 w-56">
						<DropdownGroup>
							<DropdownItem href="/my-scans">My Scans</DropdownItem>
						</DropdownGroup>
						<DropdownGroup>
							<DropdownItem onclick={submitAddCharacter} class="cursor-pointer">
								Add Character
							</DropdownItem>
							{#if data?.session?.eve?.linkedCharacters?.some((character) => !character.isPrimary)}
								<li>
									<button
										type="button"
										aria-expanded={changeMainOpen}
										aria-controls="change-main-list"
										onclick={() => (changeMainOpen = !changeMainOpen)}
										class="flex w-full cursor-pointer items-center justify-between px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-600 dark:hover:text-white"
									>
										<span>Change Main</span>
										<span
											aria-hidden="true"
											class:rotate-90={changeMainOpen}
											class="inline-block transition-transform"
										>
											›
										</span>
									</button>
									{#if changeMainOpen}
										<ul id="change-main-list">
											{#each data.session.eve.linkedCharacters as character (character.characterId)}
												{#if !character.isPrimary}
													<li>
														<button
															type="button"
															onclick={() => submitSwitchMain(character.characterId)}
															class="flex w-full cursor-pointer items-center gap-2 py-2 ps-8 pe-4 text-left text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-600 dark:hover:text-white"
														>
															<Avatar
																src={character.image}
																alt={character.name}
																rounded
																size="xs"
																class="h-5 w-5 shrink-0"
															/>
															<span class="min-w-0 truncate">{character.name}</span>
														</button>
													</li>
												{/if}
											{/each}
										</ul>
									{/if}
								</li>
							{/if}
						</DropdownGroup>
						<DropdownGroup>
							<DropdownItem
								onclick={submitLogout}
								class="cursor-pointer text-red-500 hover:text-red-700 dark:hover:text-red-400"
							>
								Logout
							</DropdownItem>
						</DropdownGroup>
					</Dropdown>
				</li>
			{:else}
				<li>
					<button
						id="eve-login-trigger"
						type="button"
						aria-haspopup="menu"
						aria-expanded={loginMenuOpen}
						onclick={(event) => {
							if (isKeyboardClick(event)) loginMenuOpen = true;
						}}
						class="block cursor-pointer rounded-sm p-0 text-gray-700 hover:bg-gray-100 hover:text-gray-900 md:hover:bg-transparent dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white md:dark:hover:bg-transparent"
					>
						Login
					</button>
					<Dropdown
						simple
						triggeredBy="#eve-login-trigger"
						bind:isOpen={loginMenuOpen}
						class="z-30 w-64 p-2 [&>ul]:py-0"
					>
						<form method="POST" action="/signin">
							<input type="hidden" name="providerId" value="eveonline" />
							<input type="hidden" name="redirectTo" value={page.url.pathname} />
							<button type="submit" class="w-full cursor-pointer">
								<img
									src={asset('/eve-sso-login-black-large.png')}
									alt="Login with EVE Online"
									class="hidden w-full sm:block dark:hidden"
								/>
								<img
									src={asset('/eve-sso-login-white-large.png')}
									alt="Login with EVE Online"
									class="hidden w-full sm:dark:block"
								/>
								<img
									src={asset('/eve-sso-login-black-small.png')}
									alt="Login with EVE Online"
									class="w-full sm:hidden dark:hidden"
								/>
								<img
									src={asset('/eve-sso-login-white-small.png')}
									alt="Login with EVE Online"
									class="hidden w-full dark:block sm:dark:hidden"
								/>
							</button>
						</form>
					</Dropdown>
				</li>
			{/if}
			<DarkMode class="cursor-pointer p-0" />
		</NavUl>
	</Navbar>
	<div class="mt-12 mb-8 text-gray-900 sm:mt-16 dark:text-gray-300">
		{@render children()}
	</div>
	<Footer
		footerType="logo"
		class="bg-gray-100 p-0 shadow-none md:p-0 md:px-0 md:py-2 dark:bg-gray-800"
	>
		<div class="sm:flex sm:items-center sm:justify-between">
			<FooterLinkGroup
				class="mt-3 flex flex-wrap items-center text-sm text-gray-500 sm:mt-0 dark:text-gray-400"
			>
				<FooterLink href="/about">About</FooterLink>
				<FooterLink
					href="/ccp"
					aria-label="Fenris Creations Copyright Notice"
					title="Fenris Creations (formerly CCP Games) Copyright Notice"
				>
					<s class="decoration-2">CCP</s> FC Copyright Notice
				</FooterLink>
				<FooterLink href="/contact">Contact</FooterLink>
				<FooterLink
					class="text-blue-500 hover:underline dark:text-blue-400"
					href="https://store.eveonline.com/"
					target="_blank"
				>
					Use code <span class="font-bold text-red-500 italic dark:text-red-400">OXED</span> on the EVE
					Online Store
				</FooterLink>
			</FooterLinkGroup>
			<FooterBrand
				imgClass="me-4 w-auto h-16"
				href="https://www.eveonline.com/partners"
				target="_blank"
				src={asset('/PartnerBadge2.png')}
				alt="Partner Link"
			/>
		</div>
	</Footer>
</div>
