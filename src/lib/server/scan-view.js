/**
 * What the scan page and the link preview image show: the scan and its paired scan. The
 * paired scan is the latest earlier scan of the other type in the same group.
 */
import { getScanByID, getScanTimeline } from '../database/scans.js';
import { withSpan } from './tracer.js';

/** @param {Awaited<ReturnType<typeof getScanTimeline>>} timeline oldest first */
function findPairedScan(timeline, scan) {
	return timeline.findLast(
		(item) => item.scan_type !== scan.scan_type && item.created_at < scan.created_at
	);
}

/**
 * @param {string} scanId
 * @returns {Promise<{
 *   scan: NonNullable<Awaited<ReturnType<typeof getScanByID>>>,
 *   paired: Awaited<ReturnType<typeof getScanByID>>,
 *   timeline: Awaited<ReturnType<typeof getScanTimeline>>,
 *   local: any, directional: any
 * } | null>} null when the scan does not exist. `local` and `directional` hold the scan data
 *   of that type, or null
 */
export async function getScanView(scanId) {
	return withSpan(
		'server.scan_view.get',
		async (span) => {
			const scan = await getScanByID(scanId);
			if (!scan) return null;

			const timeline = await getScanTimeline(scan.group_id);
			const pairedId = findPairedScan(timeline, scan)?.id;
			const paired = pairedId ? await getScanByID(pairedId) : null;
			const dataOf = (type) =>
				[scan, paired].find((shown) => shown?.scan_type === type)?.data ?? null;

			const local = dataOf('local');
			const directional = dataOf('directional');
			span.setAttributes({
				'scan.group_id': scan.group_id,
				'scan.type': scan.scan_type,
				'scan.group_size': timeline.length,
				'scan.paired_id': pairedId ?? 'none',
				'scan.has_local': !!local,
				'scan.has_directional': !!directional
			});
			return { scan, paired, timeline, local, directional };
		},
		{ 'scan.id': scanId }
	);
}
