// Pure logic for the "validate_semver" tool. Deliberately has zero Workers or
// MCP SDK imports, so it can be tested with plain vitest (Node), without
// needing the Cloudflare runtime, and reused from src/index.ts.
//
// Uses npm's real semver engine (the same one that resolves `^`/`~` ranges in
// package.json), not a model guess about what a range should match. The
// `semver` package itself already rejects strings longer than 256 characters
// (built-in ReDoS protection), but we still cap the number of ranges per call
// so the work doesn't multiply.

import { satisfies, valid, validRange } from "semver";

export const MAX_RANGES = 50;
export const MAX_RANGE_LENGTH = 256;

export interface ValidateSemverInput {
	version: string;
	ranges: string[];
	include_prereleases?: boolean;
}

export interface RangeResult {
	range: string;
	valid_range: boolean;
	normalized_range: string | null;
	satisfies: boolean | null;
	error: string | null;
}

export interface ValidateSemverOutput {
	valid_version: boolean;
	normalized_version: string | null;
	error: string | null;
	results: RangeResult[];
}

export function validateSemver({ version, ranges, include_prereleases = false }: ValidateSemverInput): ValidateSemverOutput {
	if (ranges.length > MAX_RANGES) {
		return {
			valid_version: false,
			normalized_version: null,
			error: `Received ${ranges.length} ranges; the maximum is ${MAX_RANGES}.`,
			results: [],
		};
	}

	const tooLong = ranges.find((r) => r.length > MAX_RANGE_LENGTH);
	if (tooLong !== undefined) {
		return {
			valid_version: false,
			normalized_version: null,
			error: `A range exceeds the maximum of ${MAX_RANGE_LENGTH} characters.`,
			results: [],
		};
	}

	// `semver.valid` is the single source of truth for whether `version` is a
	// well-formed semver (including prerelease and build metadata). If it
	// isn't, there's no point evaluating ranges against it.
	const normalizedVersion = valid(version);
	if (normalizedVersion === null) {
		return {
			valid_version: false,
			normalized_version: null,
			error: `"${version}" is not a valid semver version (expected format: MAJOR.MINOR.PATCH[-prerelease][+build]).`,
			results: [],
		};
	}

	const options = { includePrerelease: include_prereleases };

	const results: RangeResult[] = ranges.map((range) => {
		// `semver.validRange` returns the normalized form of the range (expanded
		// comparators) if it's valid, or null if it isn't — useful both for
		// validation and to show how the engine interpreted it.
		const normalizedRange = validRange(range, options);

		if (normalizedRange === null) {
			return {
				range,
				valid_range: false,
				normalized_range: null,
				satisfies: null,
				error: `"${range}" is not a valid semver range.`,
			};
		}

		return {
			range,
			valid_range: true,
			normalized_range: normalizedRange,
			satisfies: satisfies(normalizedVersion, range, options),
			error: null,
		};
	});

	return { valid_version: true, normalized_version: normalizedVersion, error: null, results };
}
