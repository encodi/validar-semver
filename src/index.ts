import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { getPaymentContext, PRICE_SEMVER } from "./payments";
import { MAX_RANGES, MAX_RANGE_LENGTH, validarSemver } from "./tools/semver";

// createServer() arma un McpServer nuevo y registra las tools disponibles.
// Cloudflare la invoca en cada request (ver createMcpHandler más abajo), así
// que no hay estado compartido entre llamadas: cada invocación de una tool
// es autocontenida. Lo único que persiste entre requests (reusando el
// isolate "warm") es la configuración de cobro de getPaymentContext() —
// infraestructura, no datos de usuario; ver payments.ts.
async function createServer(env: Env) {
	const server = new McpServer({
		name: "validar-semver",
		version: "1.0.0",
	});

	const { paidSemver } = await getPaymentContext(env);

	// --- Tool: validar_semver ---------------------------------------------
	server.registerTool(
		"validar_semver",
		{
			title: "Validar rangos semver",
			description: `Resuelve satisfacción real de rangos semver (ej: "^1.2.3", "~2.0", "2.x", ">=1.0.0 <2.0.0") contra una versión, usando el mismo motor semver que usa npm (paquete "semver"), no una suposición del modelo sobre qué debería matchear. Cuesta ${PRICE_SEMVER} USDC (Base) por llamada.`,
			inputSchema: z.object({
				version: z
					.string()
					.max(256)
					.describe('La versión semver a evaluar (ej: "1.2.3", "1.2.3-beta.1", "v2.0.0").'),
				ranges: z
					.array(z.string().max(MAX_RANGE_LENGTH))
					.min(1)
					.max(MAX_RANGES)
					.describe(
						`Lista de rangos semver a evaluar contra la versión, uno por uno. Máximo ${MAX_RANGES} rangos, ${MAX_RANGE_LENGTH} caracteres cada uno.`,
					),
				include_prereleases: z
					.boolean()
					.optional()
					.describe(
						"Si true, permite que una versión pre-release (ej: 1.3.0-beta.1) matchee rangos que no mencionan explícitamente esa misma tupla major.minor.patch en pre-release. Default false (comportamiento estándar de npm/semver).",
					),
			}),
			outputSchema: z.object({
				valid_version: z.boolean().describe("false si `version` no es un semver válido."),
				normalized_version: z
					.string()
					.nullable()
					.describe('Forma normalizada de `version` (ej: "v1.2.3" -> "1.2.3"). null si valid_version es false.'),
				error: z.string().nullable().describe("Mensaje de error si valid_version es false; null si es válida."),
				results: z
					.array(
						z.object({
							range: z.string(),
							valid_range: z.boolean().describe("false si ese range no es un rango semver válido."),
							normalized_range: z
								.string()
								.nullable()
								.describe("Forma normalizada del rango (comparadores expandidos). null si valid_range es false."),
							satisfies: z
								.boolean()
								.nullable()
								.describe("true/false si la versión satisface el rango. null si valid_range es false."),
							error: z.string().nullable().describe("Mensaje de error si valid_range es false; null si es válido."),
						}),
					)
					.describe("Un resultado por cada range, en el mismo orden en que se recibieron."),
			}),
		},
		paidSemver(async ({ version, ranges, include_prereleases }) => {
			const output = validarSemver({ version, ranges, include_prereleases });
			return {
				// "content" es el resultado en formato "para humanos/LLM": el cliente
				// MCP casi siempre le muestra esto al modelo que llamó a la tool.
				content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
				// "structuredContent" es el mismo resultado pero como JSON tipado,
				// validado contra outputSchema. Útil para clientes que quieren
				// consumir el resultado programáticamente en vez de parsear texto.
				structuredContent: output,
			};
		}),
	);

	return server;
}

// createMcpHandler envuelve createServer() en un handler HTTP que implementa
// el transporte MCP completo (JSON-RPC sobre HTTP, incluyendo "initialize",
// "tools/list" y "tools/call"). Al pasarle una función factory (no una
// instancia ya creada), el handler arma un McpServer nuevo por request
// entrante — coherente con "sin estado persistente, cada llamada
// autocontenida".
//
// createServer necesita `env` (para las credenciales de CDP en payments.ts),
// pero el factory que espera createMcpHandler no lo recibe directamente —
// así que se arma el handler una sola vez, capturando `env` por closure en el
// primer request. `env` no cambia entre requests de un mismo deploy (son
// bindings/secrets fijos, no datos por-request), así que cachearlo del primer
// request es seguro y evita reconstruir el handler en cada llamada.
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
