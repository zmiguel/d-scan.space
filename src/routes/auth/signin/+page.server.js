import { redirect } from '@sveltejs/kit';
import { safeRedirectPath } from '#lib/server/redirects.js';

/** Error codes set by `completeSignIn` (src/auth.js). */
const ERROR_MESSAGES = {
	linked:
		'This character is already linked to another D-Scan Space account. Log out first to sign in with it.',
	denied: 'EVE Online did not confirm who owns this character, so you were not signed in.',
	ended:
		'Your session has ended. Log in with a character that is already linked to your account, then add the new one.',
	failed: 'The EVE Online sign-in was cancelled, expired or failed. Please try again.'
};

/** @type {import('./$types').PageServerLoad} */
export async function load({ locals, url }) {
	const error = url.searchParams.get('error');
	const redirectTo = safeRedirectPath(url.searchParams.get('redirectTo'));
	if (!error && (await locals.auth())) redirect(303, redirectTo);

	return {
		redirectTo,
		error:
			error &&
			(Object.hasOwn(ERROR_MESSAGES, error) ? ERROR_MESSAGES[error] : ERROR_MESSAGES.failed)
	};
}
