import { getScanGroupByID, setScanGroupSystemIfOwnerAndUnset } from '#lib/database/scans.js';
import { getSystemByName } from '#lib/database/sde.js';
import { getScanView } from '#lib/server/scan-view.js';
import { withSpan } from '#lib/server/tracer.js';
import { error, fail, redirect } from '@sveltejs/kit';

/** @satisfies {import('./$types').Actions} */
export const actions = {
	setSystem: async (event) => {
		const { request, params, locals } = event;
		return await withSpan(
			'route.scan_detail.set_system',
			async (span) => {
				const session = await locals.auth();
				const userId = session?.user?.id ?? null;
				const primaryCharacterName = session?.eve?.characterName ?? session?.user?.name ?? null;

				if (!userId) {
					return fail(401, { message: 'You must be logged in to set a system.' });
				}

				const formData = await request.formData();
				const systemName = String(formData.get('system_name') ?? '').trim();
				if (!systemName) {
					return fail(400, { message: 'Please select a system.' });
				}

				const groupId = params.group;
				const scanGroup = await getScanGroupByID(groupId);
				if (!scanGroup) {
					return fail(404, { message: 'Scan group not found.' });
				}

				if (scanGroup.created_by !== userId) {
					return fail(403, { message: 'Only the scan group creator can set the system.' });
				}

				if (scanGroup.system) {
					return fail(409, { message: 'This scan group already has a system set.' });
				}

				const system = await getSystemByName(systemName);
				if (!system) {
					return fail(400, { message: 'Selected system was not found.' });
				}

				const systemPayload = {
					id: Number(system.id),
					name: system.name,
					constellation: system.constellation,
					region: system.region,
					security: Number(system.secStatus)
				};

				const wasUpdated = await setScanGroupSystemIfOwnerAndUnset({
					groupId,
					userId,
					system: systemPayload,
					primaryCharacterName
				});

				span.setAttributes({
					'scan.group_id': groupId,
					'user.id': userId,
					'user.primary_character_name': primaryCharacterName ?? 'unknown',
					'system.name': system.name,
					'system.updated': wasUpdated
				});

				if (!wasUpdated) {
					return fail(409, { message: 'System can no longer be edited for this scan group.' });
				}

				return {
					success: true
				};
			},
			{},
			{},
			event
		);
	}
};

export async function load(event) {
	return await withSpan(
		'route.scan_detail.load',
		async (span) => {
			const { group, scan } = event.params;
			const session = await event.locals.auth();
			const userId = session?.user?.id ?? null;

			span.setAttributes({
				'scan.group_id': group,
				'scan.id': scan,
				'page.type': 'scan_detail'
			});

			const view = await getScanView(scan);
			if (!view) {
				span.setAttributes({
					'scan.found': false,
					'response.status': 404
				});
				throw error(404, 'Scan not found');
			}
			const { scan: thisScan, paired, timeline, local, directional } = view;

			// A scan only belongs to one group. Opening it under another group id would mix
			// that group's timeline/permissions with this scan, so send it to its real URL.
			if (thisScan.group_id !== group) {
				span.setAttributes({
					'scan.group_mismatch': true,
					'response.status': 301
				});
				redirect(301, `/scan/${thisScan.group_id}/${scan}`);
			}

			span.setAttributes({
				'scan.found': true,
				'scan.type': thisScan.scan_type,
				'user.id': userId ?? 'anonymous'
			});

			const owner = thisScan.group_created_by;

			return {
				system: thisScan.system,
				isPublic: thisScan.public,
				canEditSystem: !thisScan.system && !!userId && owner === userId,
				canUpdateScan: !owner || owner === userId,
				created_at: thisScan.created_at,
				local,
				directional,
				related: timeline,
				// The other scan type shown alongside this one, so the page can say how old
				// that data is.
				pairedScan: paired && {
					id: paired.id,
					scan_type: paired.scan_type,
					created_at: paired.created_at
				},
				params: {
					group: group,
					scan: scan
				}
			};
		},
		{
			'route.id': 'scan_detail'
		},
		{},
		event
	);
}
