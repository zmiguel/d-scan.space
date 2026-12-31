<script>
	import EveLoginForm from '#lib/components/EveLoginForm.svelte';
	import MetaTags from '#lib/components/MetaTags.svelte';

	let { data } = $props();
</script>

<MetaTags title="Login" noIndex />

<div class="mx-auto max-w-sm text-center">
	<h1 class="mb-4 text-3xl font-bold">Login</h1>
	{#if data.error}
		<p
			role="alert"
			class="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-200"
		>
			{data.error}
		</p>
	{/if}
	<EveLoginForm redirectTo={data.redirectTo} />
</div>
