import { fail, redirect } from '@sveltejs/kit';
import { withSpan } from '$lib/server/tracer.js';
import { readScanForm, rejectionPayload, submitScan } from '$lib/server/scan-submission.js';

/**
 * `/scan` has no page of its own (only the form actions). A plain visit goes to the
 * paste form; after a failed non-JavaScript submission the browser follows a 303.
 */
export function load({ request }) {
	redirect(request.method === 'GET' ? 301 : 303, '/');
}

/**
 * Paste problems (empty, too large, unrecognized format, nothing resolvable) are
 * returned with `fail()` so the form keeps the text and shows the reason and the first
 * offending lines.
 * @param {'create' | 'update'} action
 * @param {(data: FormData) => object} target where the scan goes (see submitScan)
 */
const submitAction = (action, target) => (event) =>
	withSpan(
		`route.scan.${action}`,
		async (span) => {
			const session = await event.locals.auth();
			const user = {
				id: session?.user?.id ?? null,
				characterName: session?.eve?.characterName ?? session?.user?.name ?? null
			};

			const form = await readScanForm(event.request);
			const submitted = form.ok
				? await submitScan(
						{ content: form.data.get('scan_content'), user, ...target(form.data) },
						span,
						event
					)
				: form;
			if (!submitted.ok) {
				return fail(submitted.status, rejectionPayload(submitted, span, action));
			}

			redirect(303, `/scan/${submitted.groupId}/${submitted.scanId}`);
		},
		{},
		{},
		event
	);

/** @satisfies {import('./$types').Actions} */
export const actions = {
	create: submitAction('create', (data) => ({ isPublic: data.has('is_public') })),
	update: submitAction('update', (data) => ({ appendTo: data.get('scan_group') }))
};
