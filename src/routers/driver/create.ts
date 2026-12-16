/*
 * Copyright © 2026 Metreeca srl
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * Creation handler.
 *
 * @module
 */

import { validate } from "@grafctory/blue";
import { getShapeTarget } from "@grafctory/blue/reference";
import { getShapeId, type ResourceShape } from "@grafctory/blue/resource";
import { blueprint } from "@grafctory/blue/value";
import { error, isObject, type Lazy, type Optional } from "@grafctory/core";
import { internalize } from "@grafctory/core/resource";
import { Conflict, Created } from "@grafctory/http";
import type { RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { collection } from "./_blue/collection.js";
import { base, body, checked, type Decoder, handler, storage, target } from "./index.core.js";


/**
 * Serves `POST` requests on a container.
 *
 * Creates a resource from the JSON body of the request in the collection the addressed resource holds, the only
 * multi-valued member of the shape ranging over resources. The body is validated against the shape of the collected
 * resources. Where that shape names its resources, the container alone names the new one. A body stating an identifier
 * is rejected, even where `decode` states it. The new identifier is derived from the `Slug` header, or generated where
 * the header is missing or holds no letter or digit. It is resolved against the container, so the new resource always
 * lands inside the container, whatever name the client suggests through the `Slug` header.
 *
 * - `201 Created` with a `Location` header pointing to the new resource, root-relative where it shares the base
 * - `409 Conflict` where the store refuses to create the resource, as when its identifier is taken
 * - `422 Unprocessable Content` where the body states an identifier
 *
 * @param opts Handler options
 * @param opts.shape The shape of the container each request addresses, possibly deferred to break definition cycles
 * @param opts.decode Prepares the decoded JSON body of each request before it is validated, so that defaults may be
 *     filled in or values derived from the request, as when stamping the resource with its author
 *
 * @returns A handler creating a resource in the container each request addresses
 *
 * @throws {@link !TypeError | TypeError} Where `shape` holds no collection ranging over resources, or several
 */
export function create({ shape, decode }: {

	readonly shape: Lazy<ResourceShape>
	readonly decode?: Decoder

}): RequestHandler {

	const model = { [collection(shape, range => getShapeTarget(range) !== undefined)]: {} };
	const items = blueprint(shape, model);
	const id = getShapeId(items);

	return handler(async (request, response) => {

		const entry = target(request);
		const state = await body(request, decode);

		const draft = !isObject(state) || id === undefined ? state
			: id in state ? error(new RangeError(`unexpected resource identifier <${JSON.stringify(state[id])}>`))
				: { ...state, [id]: new URL(slug(request.get("Slug") ?? "") ?? randomUUID(), entry).href };

		const created = await storage(request).create({
			entry,
			shape,
			model,
			state: checked(validate(draft, { shape: items }))
		});

		created === undefined
			? response.status(Conflict).end()
			: response.status(Created).location(internalize(base(request), created)).end();

	});

}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Converts client-suggested text into a URL-friendly slug.
 *
 * Supports the `Slug` header of a creation request, so that a client may suggest a readable name for the resource it
 * creates. The text is URL-decoded and lowercased, and its diacritical marks are dropped. Each run of characters other
 * than letters and digits becomes a single hyphen, so the slug is safe to use as an IRI path segment.
 *
 * @param text The text to convert, possibly URL-encoded
 *
 * @returns The slug `text` converts to, or `undefined` where no letter or digit is left
 *
 * @see {@link https://datatracker.ietf.org/doc/html/rfc5023#section-9.7 RFC 5023 § 9.7 - The Slug Header}
 */
export function slug(text: string): Optional<string> {

	const words = decodeURIComponent(text)
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

	return words === "" ? undefined : words.replace(/\s+/g, "-").toLowerCase();

}

