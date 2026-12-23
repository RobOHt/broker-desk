import { defineConfig, exports } from "cf/config";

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
		exports: {
			BrokerWorkspaceDO: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
