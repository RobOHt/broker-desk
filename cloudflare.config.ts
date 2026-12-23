import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
	worker: {
		name: "broker-desk",
		compatibilityDate: "2026-04-01",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "./src/server.ts",
		observability: {
			enabled: true,
		},
		env: {
			BROKER_WORKSPACE: bindings.durableObject({
				/**
				 * cf migrate: `BROKER_WORKSPACE` binds to `BrokerWorkspaceDO`, which this Worker exports. Use `exports.BrokerWorkspaceDO` from `cloudflare:workers` (or `ctx.exports.BrokerWorkspaceDO`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `BROKER_WORKSPACE` from `worker.env`.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "broker-desk",
				exportName: "BrokerWorkspaceDO",
			}),
		},
		exports: {
			BrokerWorkspaceDO: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
