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
			// Set with `cf workers secrets`, never in this file. Without it Ava uses her script.
			OPENROUTER_API_KEY: bindings.secret(),
			// From Google Cloud, for signing in. Set the same way.
			GOOGLE_CLIENT_ID: bindings.secret(),
			GOOGLE_CLIENT_SECRET: bindings.secret(),
			// Per network, per minute. High enough for a whole office.
			REQUEST_LIMIT: bindings.rateLimit({ namespace: "4410", simple: { limit: 600, period: 60 } }),
		},
		exports: {
			AiBudgetDO: exports.durableObject({
				storage: "sqlite",
			}),
			OfficeDO: exports.durableObject({
				storage: "sqlite",
			}),
			BrokerWorkspaceDO: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
