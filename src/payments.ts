// x402 billing layer: every tool call pays once before it executes. The
// payment travels inside the MCP JSON-RPC itself (the `_meta` field), not as
// an HTTP header — so the transport doesn't need to change, only each tool
// handler gets wrapped with `paid(...)`.
//
// Network: Base mainnet — real money (real USDC). eip155:8453 is Base's
// CAIP-2 chain id; eip155:84532 would be Base Sepolia (testnet).
//
// Facilitator: the public one at x402.org (`https://x402.org/facilitator`)
// does NOT support Base mainnet — verified live, it only has testnets (Base
// Sepolia, Solana devnet, etc.). Charging on mainnet requires the Coinbase
// Developer Platform (CDP) facilitator, which does support real Base. It
// needs a free API key (CDP_API_KEY_ID / CDP_API_KEY_SECRET, set as Wrangler
// secrets — never hardcoded here or committed).

import { createFacilitatorConfig } from "@coinbase/x402";
import { createPaymentWrapper, x402ResourceServer } from "@x402/mcp";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";

export const NETWORK = "eip155:8453";
export const PAY_TO = "0xF3aF5902240Ea7fb277748Ad5DA7Eb7582E5601e";

export const PRICE_SEMVER = "$0.01";

type PaymentWrapper = ReturnType<typeof createPaymentWrapper>;

export interface PaymentWrappers {
	paidSemver: PaymentWrapper;
}

async function buildPaymentContext(cdpApiKeyId: string, cdpApiKeySecret: string): Promise<PaymentWrappers> {
	const facilitatorConfig = createFacilitatorConfig(cdpApiKeyId, cdpApiKeySecret);
	const facilitatorClient = new HTTPFacilitatorClient(facilitatorConfig);
	const resourceServer = new x402ResourceServer(facilitatorClient);
	resourceServer.register(NETWORK, new ExactEvmScheme());
	// initialize() asks the facilitator which schemes/networks it supports —
	// the only network call in this whole file.
	await resourceServer.initialize();

	const wrapperFor = async (price: string) => {
		const accepts = await resourceServer.buildPaymentRequirements({
			scheme: "exact",
			network: NETWORK,
			payTo: PAY_TO,
			price,
		});
		return createPaymentWrapper(resourceServer, { accepts });
	};

	const [paidSemver] = await Promise.all([wrapperFor(PRICE_SEMVER)]);

	return { paidSemver };
}

// Memoized at module scope: the Workers isolate is reused across requests
// (warm start), so resourceServer.initialize() and buildPaymentRequirements
// run once per isolate, not on every call. If it fails (facilitator down,
// invalid credentials), the cache is cleared so the next request retries
// instead of staying broken until the isolate recycles.
let paymentContextPromise: Promise<PaymentWrappers> | null = null;

export function getPaymentContext(env: Pick<Env, "CDP_API_KEY_ID" | "CDP_API_KEY_SECRET">): Promise<PaymentWrappers> {
	if (!paymentContextPromise) {
		paymentContextPromise = buildPaymentContext(env.CDP_API_KEY_ID, env.CDP_API_KEY_SECRET).catch((err) => {
			paymentContextPromise = null;
			throw err;
		});
	}
	return paymentContextPromise;
}
