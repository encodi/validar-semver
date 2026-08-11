// Local dev server that does NOT use wrangler/workerd.
//
// Why it exists: workerd (the real Cloudflare Workers runtime) requires
// macOS 13.5+, and this machine has an older version, so `wrangler dev`
// fails with a hard error. The handler in src/index.ts, on the other hand,
// is plain Fetch API (Request/Response) with no Cloudflare bindings (no KV,
// no Durable Objects, no real `env`/`ctx`) — so it runs the same in plain
// Node. This file just translates between Node's HTTP server (node:http)
// and the standard Request/Response the handler expects, so the tools can be
// tested with curl or the MCP Inspector without depending on wrangler or a
// Cloudflare account.
//
// This does NOT replace testing with wrangler dev/deploy at some point (to
// confirm it also runs fine inside the real Cloudflare runtime), but for
// iterating on tool logic it's equivalent: it's the exact same code from
// src/index.ts.

import { existsSync } from "node:fs";
import http from "node:http";
import { Readable } from "node:stream";
import worker from "../src/index";

// Credentials live outside this repo, shared across all tools in this
// factory (see ~/.mcp-tools-factory-credentials.env), not in a per-project
// local `.dev.vars`.
const sharedCredentialsPath = `${process.env.HOME}/.mcp-tools-factory-credentials.env`;
if (existsSync(sharedCredentialsPath)) {
	process.loadEnvFile(sharedCredentialsPath);
}

const env = {
	CDP_API_KEY_ID: process.env.CDP_API_KEY_ID ?? "",
	CDP_API_KEY_SECRET: process.env.CDP_API_KEY_SECRET ?? "",
} as Env;

const PORT = Number(process.env.PORT ?? 8787);

function toWebHeaders(nodeHeaders: http.IncomingHttpHeaders): Headers {
	const headers = new Headers();
	for (const [key, value] of Object.entries(nodeHeaders)) {
		if (value === undefined) continue;
		if (Array.isArray(value)) {
			for (const v of value) headers.append(key, v);
		} else {
			headers.set(key, value);
		}
	}
	return headers;
}

const server = http.createServer(async (req, res) => {
	try {
		const host = req.headers.host ?? `localhost:${PORT}`;
		const url = `http://${host}${req.url}`;
		const hasBody = req.method !== "GET" && req.method !== "HEAD";

		const request = new Request(url, {
			method: req.method,
			headers: toWebHeaders(req.headers),
			// @ts-expect-error -- Node needs duplex:"half" for body streaming, not typed in RequestInit yet.
			duplex: hasBody ? "half" : undefined,
			body: hasBody ? (Readable.toWeb(req) as unknown as ReadableStream) : undefined,
		});

		// ctx is empty because this handler doesn't use any Cloudflare bindings
		// beyond `env` (see the comment above). If you add KV/DO/etc later, this
		// shim won't be enough anymore and you'll need to test with wrangler dev.
		const response = await worker.fetch(request, env, {} as ExecutionContext);

		res.statusCode = response.status;
		response.headers.forEach((value, key) => res.setHeader(key, value));

		if (response.body) {
			Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream).pipe(res);
		} else {
			res.end();
		}
	} catch (err) {
		res.statusCode = 500;
		res.end(`Internal dev shim error: ${err instanceof Error ? err.stack : String(err)}`);
	}
});

server.listen(PORT, () => {
	console.log(`MCP server (Node, no wrangler) listening on http://localhost:${PORT}/mcp`);
});
