import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { getPaymentContext, PRICE_SEMVER } from "./payments";
import { MAX_RANGES, MAX_RANGE_LENGTH, validateSemver } from "./tools/semver";

// createServer() builds a fresh McpServer and registers the available tools.
// Cloudflare invokes it on every request (see createMcpHandler below), so
// there's no shared state between calls: each tool invocation is
// self-contained. The only thing that persists across requests (by reusing
// the warm isolate) is the billing config from getPaymentContext() —
// infrastructure, not user data; see payments.ts.
async function createServer(env: Env) {
	const server = new McpServer({
		name: "validar-semver",
		version: "1.0.1",
	});

	const { paidSemver } = await getPaymentContext(env);

	// --- Tool: validate_semver ---------------------------------------------
	server.registerTool(
		"validate_semver",
		{
			title: "Validate semver ranges",
			description: `Resolves real semver range satisfaction (e.g. "^1.2.3", "~2.0", "2.x", ">=1.0.0 <2.0.0") against a version, using the same semver engine npm uses (the "semver" package), not a model guess about what should match. Costs ${PRICE_SEMVER} USDC (Base) per call.`,
			inputSchema: z.object({
				version: z
					.string()
					.max(256)
					.describe('The semver version to evaluate (e.g. "1.2.3", "1.2.3-beta.1", "v2.0.0").'),
				ranges: z
					.array(z.string().max(MAX_RANGE_LENGTH))
					.min(1)
					.max(MAX_RANGES)
					.describe(
						`List of semver ranges to evaluate against the version, one by one. Max ${MAX_RANGES} ranges, ${MAX_RANGE_LENGTH} characters each.`,
					),
				include_prereleases: z
					.boolean()
					.optional()
					.describe(
						"If true, allows a prerelease version (e.g. 1.3.0-beta.1) to match ranges that don't explicitly mention that same major.minor.patch tuple as a prerelease. Defaults to false (standard npm/semver behavior).",
					),
			}),
			outputSchema: z.object({
				valid_version: z.boolean().describe("false if `version` isn't a valid semver."),
				normalized_version: z
					.string()
					.nullable()
					.describe('Normalized form of `version` (e.g. "v1.2.3" -> "1.2.3"). null if valid_version is false.'),
				error: z.string().nullable().describe("Error message if valid_version is false; null if valid."),
				results: z
					.array(
						z.object({
							range: z.string(),
							valid_range: z.boolean().describe("false if that range isn't a valid semver range."),
							normalized_range: z
								.string()
								.nullable()
								.describe("Normalized form of the range (expanded comparators). null if valid_range is false."),
							satisfies: z
								.boolean()
								.nullable()
								.describe("true/false whether the version satisfies the range. null if valid_range is false."),
							error: z.string().nullable().describe("Error message if valid_range is false; null if valid."),
						}),
					)
					.describe("One result per range, in the same order they were received."),
			}),
		},
		paidSemver(async ({ version, ranges, include_prereleases }) => {
			const output = validateSemver({ version, ranges, include_prereleases });
			return {
				// "content" is the "human/LLM-facing" result: MCP clients almost
				// always show this to the model that called the tool.
				content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
				// "structuredContent" is the same result as typed JSON, validated
				// against outputSchema. Useful for clients that want to consume the
				// result programmatically instead of parsing text.
				structuredContent: output,
			};
		}),
	);

	return server;
}

// createMcpHandler wraps createServer() in an HTTP handler that implements
// the full MCP transport (JSON-RPC over HTTP, including "initialize",
// "tools/list" and "tools/call"). Passing it a factory function (not an
// already-built instance) makes the handler build a fresh McpServer per
// incoming request — consistent with "no persistent state, each call
// self-contained".
//
// createServer needs `env` (for the CDP credentials in payments.ts), but the
// factory createMcpHandler expects doesn't receive it directly — so the
// handler is built once, capturing `env` by closure on the first request.
// `env` doesn't change across requests within a single deploy (they're fixed
// bindings/secrets, not per-request data), so caching it from the first
// request is safe and avoids rebuilding the handler on every call.
let mcpHandler: ReturnType<typeof createMcpHandler> | null = null;

function getMcpHandler(env: Env) {
	mcpHandler ??= createMcpHandler(() => createServer(env));
	return mcpHandler;
}

export default {
	fetch(request: Request, env: Env, ctx: ExecutionContext) {
		return getMcpHandler(env)(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;
