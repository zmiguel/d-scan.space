<script>
	import { asset } from '$app/paths';

	/** @type {{ redirectTo: string }} */
	let { redirectTo } = $props();
</script>

<form method="POST" action="/signin">
	<input type="hidden" name="redirectTo" value={redirectTo} />
	<button type="submit" class="w-full cursor-pointer">
		<img
			src={asset('eve-sso-login-black-large.png')}
			alt="Login with EVE Online"
			class="hidden w-full sm:block dark:hidden"
		/>
		<img
			src={asset('eve-sso-login-white-large.png')}
			alt="Login with EVE Online"
			class="hidden w-full sm:dark:block"
		/>
		<img
			src={asset('eve-sso-login-black-small.png')}
			alt="Login with EVE Online"
			class="w-full sm:hidden dark:hidden"
		/>
		<img
			src={asset('eve-sso-login-white-small.png')}
			alt="Login with EVE Online"
			class="hidden w-full dark:block sm:dark:hidden"
		/>
	</button>
</form>
