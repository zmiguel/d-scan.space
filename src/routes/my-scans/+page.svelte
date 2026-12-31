<script>
	import { page } from '$app/state';
	import EveLoginForm from '#lib/components/EveLoginForm.svelte';
	import MetaTags from '#lib/components/MetaTags.svelte';
	import ScanList from '#lib/components/ScanList.svelte';

	let { data } = $props();
</script>

<MetaTags
	title="My Scans"
	description="Browse your private and public scans on D-Scan Space."
	noIndex
/>

<div class="container mx-auto px-0">
	<div
		class="min-h-[500px] rounded-sm border border-gray-200 bg-white p-2 shadow-sm dark:border-gray-700 dark:bg-gray-700"
	>
		{#if data.requiresLogin}
			<div class="flex min-h-[300px] flex-col items-center justify-center gap-4 p-4 text-center">
				<p class="text-sm sm:text-base">You need to login to view your personal scans.</p>
				<EveLoginForm redirectTo={page.url.pathname} />
			</div>
		{:else}
			<ScanList
				basePath="/my-scans"
				scans={data.scans}
				total={data.total}
				page={data.page}
				pageCount={data.pageCount}
				query={data.query}
				type={data.type}
				showVisibility
				emptyText="You have no scans yet"
			/>
		{/if}
	</div>
</div>
