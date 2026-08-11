import { describe, expect, it } from "vitest";
import { MAX_RANGES, MAX_RANGE_LENGTH, validateSemver } from "./semver";

describe("validateSemver", () => {
	it("resolves real satisfaction for caret and tilde ranges", () => {
		const out = validateSemver({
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

	it("normalizes a version with a 'v' prefix", () => {
		const out = validateSemver({ version: "v1.2.3", ranges: ["^1.0.0"] });

		expect(out.valid_version).toBe(true);
		expect(out.normalized_version).toBe("1.2.3");
		expect(out.results[0].satisfies).toBe(true);
	});

	it("doesn't crash on an invalid version: returns a clear error and no results", () => {
		const out = validateSemver({ version: "not-a-semver", ranges: ["^1.0.0"] });

		expect(out.valid_version).toBe(false);
		expect(out.error).toBeTruthy();
		expect(out.results).toEqual([]);
	});

	it("reports an invalid range without invalidating the other ranges in the same call", () => {
		const out = validateSemver({ version: "1.0.0", ranges: ["^1.0.0", "not-a-range"] });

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

	it("by default, a plain range doesn't match a prerelease within its numeric bounds", () => {
		const withoutPrerelease = validateSemver({ version: "1.3.0-beta.1", ranges: ["^1.2.3"] });
		expect(withoutPrerelease.results[0].satisfies).toBe(false);

		const withPrerelease = validateSemver({
			version: "1.3.0-beta.1",
			ranges: ["^1.2.3"],
			include_prereleases: true,
		});
		expect(withPrerelease.results[0].satisfies).toBe(true);
	});

	it("enforces the maximum number of ranges per call", () => {
		const ranges = Array.from({ length: MAX_RANGES + 1 }, () => "^1.0.0");
		const out = validateSemver({ version: "1.0.0", ranges });

		expect(out.valid_version).toBe(false);
		expect(out.error).toContain(`${MAX_RANGES}`);
		expect(out.results).toEqual([]);
	});

	it("enforces the maximum length per range", () => {
		const out = validateSemver({ version: "1.0.0", ranges: ["^1.0.0".padEnd(MAX_RANGE_LENGTH + 1, "0")] });

		expect(out.valid_version).toBe(false);
		expect(out.error).toContain(`${MAX_RANGE_LENGTH}`);
		expect(out.results).toEqual([]);
	});
});
