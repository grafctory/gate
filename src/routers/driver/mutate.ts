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
 * Partial update handler.
 *
 * @module
 */

import { validate } from "@grafctory/blue";
import { getShapeId, type ResourceShape } from "@grafctory/blue/resource";
import type { Lazy } from "@grafctory/core";
import { NoContent, NotFound } from "@grafctory/http";
import type { RequestHandler } from "express";
import { checked, type Decoder, delta, handler, pin, storage, target } from "./index.core.js";


/**
 * Serves `PATCH` requests on a resource.
 *
 * Changes the resource the request addresses as the JSON body of the request states, and keeps every member the body
 * leaves out. A stated member replaces the stored one whole, and a member set to `null` is deleted.
 *
 * The body is validated against the shape as a patch, so it may not delete a required member. The store then validates
 * the resource as changed. It thus rejects a change breaking a constraint that binds the stated members to the others.
 *
 * The change always applies to the request target, so a client cannot redirect it elsewhere. A body stating no
 * identifier is completed with the request target, and a body naming another resource is rejected.
 *
 * - `204 No Content` where the resource is changed
 * - `404 Not Found` where the store holds no such resource
 * - `415 Unsupported Media Type` with an `Accept-Patch` header, where the body is not stated as `application/json`
 *
 * @param opts Handler options
 * @param opts.shape The shape of the resource each request addresses, possibly deferred to break definition cycles
 * @param opts.decode Prepares the decoded JSON body of each request before it is validated, so that values may be
 *     derived from the request, as when stamping the resource with its last editor. A member the hook states replaces
 *     the stored one, and a member it sets to `null` is deleted, as if the client had stated them
 *
 * @returns A handler changing the resource each request addresses
 */
export function mutate({ shape, decode }: {

	readonly shape: Lazy<ResourceShape>
	readonly decode?: Decoder

}): RequestHandler {

	const id = getShapeId(shape);

	return handler(async (request, response) => {

		const entry = target(request);
		const state = pin(await delta(request, decode), id, entry);

		const mutated = await storage(request).mutate({
			entry,
			shape,
			state: checked(validate(state, { shape, scope: "patch", entry }))
		});

		response.status(mutated === undefined ? NotFound : NoContent).end();

	});

}
