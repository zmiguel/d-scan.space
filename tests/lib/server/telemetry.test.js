import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { otlpMetricsEnabled, otlpSignalUrl } from '../../../src/lib/server/telemetry.js';

describe('otlpSignalUrl', () => {
	it.each([
		['http://collector:4318', 'traces', 'http://collector:4318/v1/traces'],
		['http://collector:4318/', 'metrics', 'http://collector:4318/v1/metrics'],
		['http://collector:4318/v1/traces', 'traces', 'http://collector:4318/v1/traces'],
		['http://collector:4318/v1/traces', 'metrics', 'http://collector:4318/v1/metrics'],
		['https://otel.example/otlp/v1/metrics/', 'traces', 'https://otel.example/otlp/v1/traces']
	])('%s -> %s URL', (endpoint, signal, expected) => {
		expect(otlpSignalUrl(endpoint, signal)).toBe(expected);
	});

	it.each([[undefined], [null], [''], ['   ']])('disables export for %j', (endpoint) => {
		expect(otlpSignalUrl(endpoint, 'traces')).toBeNull();
	});
});

describe('otlpMetricsEnabled (OTEL_METRICS_EXPORTER)', () => {
	it.each([[undefined], [''], ['otlp'], ['prometheus, OTLP']])(
		'pushes OTLP metrics for %j',
		(v) => {
			expect(otlpMetricsEnabled(v)).toBe(true);
		}
	);

	it.each([['prometheus'], ['none'], ['console']])('keeps metrics off OTLP for %j', (v) => {
		expect(otlpMetricsEnabled(v)).toBe(false);
	});
});

// Loader hooks and the SDK are process-wide, so startTelemetry runs in a child process.
const url = (path) => pathToFileURL(fileURLToPath(new URL(path, import.meta.url))).href;

describe('startTelemetry OTLP export', () => {
	it('sends spans to the collector, within the limits of the OTEL_* variables', async () => {
		const bodies = [];
		const collector = createServer(async (request, response) => {
			const chunks = await Array.fromAsync(request);
			if (request.url === '/v1/traces') bodies.push(Buffer.concat(chunks).toString('latin1'));
			response.end();
		});
		await new Promise((resolve) => collector.listen(0, '127.0.0.1', resolve));
		try {
			const script = `
				const { startTelemetry } = await import(${JSON.stringify(url('../../../src/lib/server/telemetry.js'))});
				const { trace } = await import('@opentelemetry/api');
				const telemetry = startTelemetry({
					serviceName: 'test', serviceVersion: '0', environment: 'test', prometheusPort: 0,
					otlpEndpoint: 'http://127.0.0.1:${collector.address().port}', metricsExporter: 'none'
				});
				await telemetry.ready;
				trace.getTracer('test').startSpan('exported-span', { attributes: { long: 'x'.repeat(9) } }).end();
				await telemetry.shutdown('test', 5000);
				process.exit(0);
			`;
			await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], {
				env: { ...process.env, LOG_LEVEL: 'silent', OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT: '4' }
			});
		} finally {
			collector.close();
		}
		expect(bodies.join()).toContain('exported-span');
		expect(bodies.join()).toContain('xxxx');
		expect(bodies.join()).not.toContain('xxxxx');
	}, 30000);
});

describe('startTelemetry ESM loader hooks', () => {
	const script = `
		const http = await import('node:http');
		const { listen } = http.Server.prototype;
		let metricsHost;
		http.Server.prototype.listen = function (options, ...rest) {
			metricsHost = options.host;
			return listen.call(this, options, ...rest);
		};
		const { startTelemetry } = await import(${JSON.stringify(url('../../../src/lib/server/telemetry.js'))});
		const telemetry = startTelemetry({
			serviceName: 'test', serviceVersion: '0', environment: 'test', prometheusPort: 0
		});
		await telemetry.ready;
		const live = await import(${JSON.stringify(url('../../fixtures/live-binding.mjs'))});
		live.update('updated');
		const { default: pg } = await import('pg');
		console.log(JSON.stringify({
			liveBinding: live.value,
			pgPatched: Boolean(pg.Client.prototype.query.__wrapped),
			metricsHost
		}));
		await telemetry.shutdown('test', 500);
		process.exit(0);
	`;

	it('patches instrumented packages, leaves other live bindings intact, serves metrics on all interfaces', async () => {
		const { stdout } = await promisify(execFile)(
			process.execPath,
			['--input-type=module', '-e', script],
			{ env: { ...process.env, OTEL_EXPORTER_OTLP_ENDPOINT: '', LOG_LEVEL: 'silent' } }
		);
		const result = JSON.parse(stdout.trim().split('\n').at(-1));
		expect(result).toEqual({ liveBinding: 'updated', pgPatched: true, metricsHost: '0.0.0.0' });
	}, 30000);
});
