import { completeSignIn } from '#auth';

/** @type {import('./$types').RequestHandler} */
export async function GET(event) {
	return completeSignIn(event);
}
