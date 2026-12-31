import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		sveltekit({
			// Packages in package.json `dependencies` stay external at runtime (adapter-node
			// bundles everything else). OpenTelemetry, pg and import-in-the-middle must be
			// external so the instrumentation can patch them.
			adapter: adapter(),
			tracing: { server: true }
		}),
		tailwindcss()
	],
	test: {
		projects: [
			{
				test: {
					name: 'server',
					environment: 'node',
					expect: { requireAssertions: true },
					include: ['src/**/*.{test,spec}.{js,ts}', 'tests/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	},
	ssr: {
		external: [
			'@opentelemetry/api',
			'@opentelemetry/auto-instrumentations-node',
			'@opentelemetry/exporter-trace-otlp-proto',
			'@opentelemetry/resources',
			'@opentelemetry/sdk-node',
			'@opentelemetry/semantic-conventions',
			'shimmer'
		],
		noExternal: []
	},
	optimizeDeps: {
		exclude: [
			'@opentelemetry/api',
			'@opentelemetry/auto-instrumentations-node',
			'@opentelemetry/exporter-trace-otlp-proto',
			'@opentelemetry/resources',
			'@opentelemetry/sdk-node',
			'@opentelemetry/semantic-conventions',
			'shimmer'
		]
	},
	build: {
		rollupOptions: {
			external: [
				'@opentelemetry/api',
				'@opentelemetry/auto-instrumentations-node',
				'@opentelemetry/exporter-trace-otlp-proto',
				'@opentelemetry/resources',
				'@opentelemetry/sdk-node',
				'@opentelemetry/semantic-conventions',
				'shimmer'
			]
		}
	}
});
