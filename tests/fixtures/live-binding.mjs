// An export reassigned after import, like `manifest` in SvelteKit's server runtime.
export let value = 'initial';

export function update(next) {
	value = next;
}
