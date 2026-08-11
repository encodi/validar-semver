// Lógica pura de la tool "validar_semver". No depende de nada de Workers ni del
// SDK de MCP a propósito: así se puede testear con vitest normal (Node), sin
// necesitar el runtime de Cloudflare, y se puede reusar desde src/index.ts.
//
// Usa el motor real de semver de npm (el mismo que resuelve `^`/`~`/rangos en
// package.json), no una suposición del modelo sobre qué debería matchear un
// rango. El propio paquete `semver` ya rechaza strings de más de 256
// caracteres (protección contra ReDoS incorporada en la librería), pero igual
// acotamos la cantidad de rangos por llamada para no multiplicar el trabajo.

import { satisfies, valid, validRange } from "semver";

export const MAX_RANGES = 50;
export const MAX_RANGE_LENGTH = 256;

export interface ValidarSemverInput {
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

export interface ValidarSemverOutput {
	valid_version: boolean;
	normalized_version: string | null;
	error: string | null;
	results: RangeResult[];
}

export function validarSemver({ version, ranges, include_prereleases = false }: ValidarSemverInput): ValidarSemverOutput {
	if (ranges.length > MAX_RANGES) {
		return {
			valid_version: false,
			normalized_version: null,
			error: `Se recibieron ${ranges.length} ranges; el máximo es ${MAX_RANGES}.`,
			results: [],
		};
	}

	const tooLong = ranges.find((r) => r.length > MAX_RANGE_LENGTH);
	if (tooLong !== undefined) {
		return {
			valid_version: false,
			normalized_version: null,
			error: `Un range supera el máximo de ${MAX_RANGE_LENGTH} caracteres.`,
			results: [],
		};
	}

	// `semver.valid` es la única fuente de verdad de si `version` es un semver
	// bien formado (incluye pre-release y metadata de build). Si no lo es, no
	// tiene sentido evaluar rangos contra ella.
	const normalizedVersion = valid(version);
	if (normalizedVersion === null) {
		return {
			valid_version: false,
			normalized_version: null,
			error: `"${version}" no es una versión semver válida (formato esperado: MAJOR.MINOR.PATCH[-prerelease][+build]).`,
			results: [],
		};
	}

	const options = { includePrerelease: include_prereleases };

	const results: RangeResult[] = ranges.map((range) => {
		// `semver.validRange` devuelve la forma normalizada del rango (comparadores
		// expandidos) si es válido, o null si no lo es — sirve tanto para validar
		// como para mostrar cómo lo interpretó el motor.
		const normalizedRange = validRange(range, options);

		if (normalizedRange === null) {
			return {
				range,
				valid_range: false,
				normalized_range: null,
				satisfies: null,
				error: `"${range}" no es un rango semver válido.`,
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
