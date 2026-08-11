import { describe, expect, it } from "vitest";
import { MAX_RANGES, MAX_RANGE_LENGTH, validarSemver } from "./semver";

describe("validarSemver", () => {
	it("resuelve satisfacción real de rangos caret y tilde", () => {
		const out = validarSemver({
			version: "1.2.3",
			ranges: ["^1.2.3", "^1.3.0", "~1.2.0", "~1.3.0", "2.x"],
		});

		expect(out.valid_version).toBe(true);
		expect(out.normalized_version).toBe("1.2.3");
		expect(out.results.map((r) => r.satisfies)).toEqual([true, false, true, false, false]);
		for (const r of out.results) {
			expect(r.valid_range).toBe(true);
			expect(r.error).toBeNull();
		}
	});

	it("normaliza una versión con prefijo 'v' y espacios", () => {
		const out = validarSemver({ version: "v1.2.3", ranges: ["^1.0.0"] });

		expect(out.valid_version).toBe(true);
		expect(out.normalized_version).toBe("1.2.3");
		expect(out.results[0].satisfies).toBe(true);
	});

	it("no crashea con una versión inválida: devuelve error claro y sin resultados", () => {
		const out = validarSemver({ version: "no-es-semver", ranges: ["^1.0.0"] });

		expect(out.valid_version).toBe(false);
		expect(out.error).toBeTruthy();
		expect(out.results).toEqual([]);
	});

	it("reporta un rango inválido sin invalidar los demás rangos de la misma llamada", () => {
		const out = validarSemver({ version: "1.0.0", ranges: ["^1.0.0", "no-es-un-rango"] });

		expect(out.valid_version).toBe(true);
		expect(out.results[0]).toEqual({
			range: "^1.0.0",
			valid_range: true,
			normalized_range: expect.any(String),
			satisfies: true,
			error: null,
		});
		expect(out.results[1].valid_range).toBe(false);
		expect(out.results[1].satisfies).toBeNull();
		expect(out.results[1].error).toBeTruthy();
	});

	it("por defecto, un rango sin tag de pre-release no matchea una pre-release dentro de sus bordes numéricos", () => {
		const sinPrerelease = validarSemver({ version: "1.3.0-beta.1", ranges: ["^1.2.3"] });
		expect(sinPrerelease.results[0].satisfies).toBe(false);

		const conPrerelease = validarSemver({
			version: "1.3.0-beta.1",
			ranges: ["^1.2.3"],
			include_prereleases: true,
		});
		expect(conPrerelease.results[0].satisfies).toBe(true);
	});

	it("respeta el máximo de rangos por llamada", () => {
		const ranges = Array.from({ length: MAX_RANGES + 1 }, () => "^1.0.0");
		const out = validarSemver({ version: "1.0.0", ranges });

		expect(out.valid_version).toBe(false);
		expect(out.error).toContain(`${MAX_RANGES}`);
		expect(out.results).toEqual([]);
	});

	it("respeta el máximo de longitud por rango", () => {
		const out = validarSemver({ version: "1.0.0", ranges: ["^1.0.0".padEnd(MAX_RANGE_LENGTH + 1, "0")] });

		expect(out.valid_version).toBe(false);
		expect(out.error).toContain(`${MAX_RANGE_LENGTH}`);
		expect(out.results).toEqual([]);
	});
});
