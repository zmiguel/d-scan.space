import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLogger } = vi.hoisted(() => ({
	mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }
}));
vi.mock('../../../src/lib/logger.js', () => ({ default: mockLogger }));

import { readScanForm, rejectionPayload } from '../../../src/lib/server/scan-submission.js';

// submitScan is tested through the form actions: tests/routes/scan.page.server.test.js

const mockSpan = { setAttributes: vi.fn() };

describe('rejectionPayload', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('returns message, failed lines and count for the form', () => {
		const failedLines = [{ line_number: 1, line: 'bad' }];

		const payload = rejectionPayload(
			{
				ok: false,
				status: 400,
				reason: 'unknown_format',
				message: 'Unrecognized scan format.',
				failedLines,
				failedLineCount: 7
			},
			mockSpan,
			'create'
		);

		expect(payload).toEqual({
			message: 'Unrecognized scan format.',
			failedLines,
			failedLineCount: 7
		});
		expect(mockSpan.setAttributes).toHaveBeenCalledWith({
			'scan.error': 'unknown_format',
			'response.status': 400,
			'scan.error.message': 'Unrecognized scan format.',
			// the trace keeps the offending lines (logs never do)
			'scan.error.failed_lines': JSON.stringify(failedLines),
			'scan.error.failed_line_count': 7
		});
	});

	it('defaults to no failed lines when the rejection has none', () => {
		const payload = rejectionPayload(
			{ ok: false, status: 413, reason: 'too_many_lines', message: 'Too many.' },
			mockSpan,
			'update'
		);

		expect(payload).toEqual({ message: 'Too many.', failedLines: [], failedLineCount: 0 });
	});

	it('never logs the pasted lines', () => {
		rejectionPayload(
			{
				ok: false,
				status: 400,
				reason: 'unknown_format',
				message: 'Unrecognized scan format.',
				failedLines: [{ line_number: 1, line: 'SECRET PASTE' }],
				failedLineCount: 1
			},
			mockSpan,
			'create'
		);

		expect(mockLogger.warn).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(mockLogger.warn.mock.calls)).not.toContain('SECRET PASTE');
	});
});

describe('readScanForm', () => {
	const requestWith = (formData, headers = {}) => ({
		headers: new Headers(headers),
		formData
	});

	it('returns the parsed form', async () => {
		const data = new FormData();
		data.set('scan_content', 'Pilot');
		await expect(readScanForm(requestWith(async () => data))).resolves.toEqual({ ok: true, data });
	});

	it('turns an over-limit body (413 cause from adapter-node) into a 413 rejection', async () => {
		const tooLarge = Object.assign(new Error('Payload Too Large'), { status: 413 });
		const parseError = new TypeError('Failed to parse body as FormData.', { cause: tooLarge });

		const result = await readScanForm(
			requestWith(async () => {
				throw parseError;
			})
		);

		expect(result).toMatchObject({ ok: false, status: 413, reason: 'payload_too_large' });
	});

	it('treats a Content-Length above BODY_SIZE_LIMIT as too large', async () => {
		const previous = process.env.BODY_SIZE_LIMIT;
		process.env.BODY_SIZE_LIMIT = '1M';
		try {
			const result = await readScanForm(
				requestWith(
					async () => {
						throw new TypeError('Failed to parse body as FormData.');
					},
					{ 'content-length': String(2 * 1024 * 1024) }
				)
			);
			expect(result).toMatchObject({ ok: false, status: 413, reason: 'payload_too_large' });
			expect(result.message).toContain('1M');
		} finally {
			if (previous === undefined) delete process.env.BODY_SIZE_LIMIT;
			else process.env.BODY_SIZE_LIMIT = previous;
		}
	});

	it('rethrows other form parsing errors', async () => {
		await expect(
			readScanForm(
				requestWith(
					async () => {
						throw new TypeError('boom');
					},
					{ 'content-length': '10' }
				)
			)
		).rejects.toThrow('boom');
	});
});
