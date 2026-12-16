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
 * Model-driven resource drivers.
 *
 * Serves resources held in a `@grafctory/keep` store, so that an Express application exposes a REST API for the
 * resources a shape describes. The application enables the HTTP methods each route supports, with no handler to write.
 *
 * ```typescript
 * server(store, { limit: 100 })
 *     .use("/products/", driver(Products).lookup().create())
 *     .use("/products/:id", driver(Product).lookup().update().mutate().delete());
 * ```
 *
 * Every driver of an application serves the store the application was created with, and identifies resources by the
 * `base` the server was started with. Drivers hold route and client templates to the application `scope`, which admits
 * only bare retrieval unless widened. A route whose template nests resources or lists a collection needs a scope
 * admitting them. Without a store, requests reaching a driver fail, and the surrounding error middleware answers them.
 *
 * IRIs sharing the scheme and authority of the base are exchanged in root-relative form. Response bodies and `Location`
 * headers always state them so, and request bodies may state them so. Decoding hooks and validation only ever see
 * absolute IRIs. Without a base, the scheme and host each request was received on stand in for it.
 *
 * Each driver is an Express handler mounted with `use()`, like a nested router. It serves the path it is mounted on,
 * with or without a trailing slash, and passes requests for paths below it on to the next handler of the stack, so
 * that the drivers of a container and of its items may be mounted on nested paths. Methods are enabled Express style,
 * on the driver itself, and may be enabled after the driver is mounted; enabling the same method again replaces its
 * options. Once at least one method is enabled, every request for the mount path is answered by the driver itself:
 *
 * - `HEAD` through the `GET` handler, where `GET` is enabled
 * - `OPTIONS` with `204 No Content` and an `Allow` header listing the methods enabled; where `PATCH` is enabled, an
 *   `Accept-Patch` header also names `application/json` as the only patch format the driver accepts
 * - any other method not enabled with `405 Method Not Allowed` and the same `Allow` header
 *
 * A driver with no method enabled passes every request on to the next handler of the surrounding stack.
 *
 * A driver created with the `virtual` option serves a resource derived from the store rather than held in it, such as
 * a listing of every instance of a class with no stored container behind it. A virtual resource holds nothing a write
 * could change, so virtual drivers support retrieval only and throw as soon as a write method is enabled on them:
 *
 * ```typescript
 * server(store, { limit: 100 })
 *     .use("/catalog/", driver(Catalog, { virtual: true }).lookup());
 * ```
 *
 * **Request bodies**
 *
 * Drivers read JSON request bodies on their own, so an application serving only drivers needs no body parser. A body
 * must be stated as `application/json`: other media types are answered with `415 Unsupported Media Type`, and a body
 * that is not valid JSON with `400 Bad Request`. Where an upstream `express.json()` has already parsed the body, the
 * driver uses that result instead of reading the request again, so the limits that parser enforces still apply.
 *
 * > [!WARNING]
 * > Drivers set no limit on the size of the bodies they read, so an untrusted client may send arbitrarily large
 * > ones. To bound them, mount `express.json({ limit })` ahead of the drivers, which then reuse the body it parses:
 * >
 * > ```typescript
 * > server(store, { limit: 100 })
 * >     .use(express.json({ limit: "1mb" }))
 * >     .use("/products/", driver(Products).lookup().create());
 * > ```
 *
 * **Failures**
 *
 * Drivers answer the failures of a request on their own:
 *
 * - `400 Bad Request` with the error message, where the query component or the JSON body cannot be decoded
 * - `415 Unsupported Media Type`, where a body is not stated as `application/json`, with an `Accept` header naming
 *   that media type, or with an `Accept-Patch` header naming it for `PATCH` requests
 * - `422 Unprocessable Content` with the violation trace as JSON, where a template or a body fails validation against
 *   the shape or the server `scope`, with the error message, where client criteria cannot be combined with those of
 *   the server template, or with the trace or message of the rejection, where the store rejects the request
 * - `422 Unprocessable Content` with the error message, where a body states an identifier it may not: any identifier
 *   when creating a resource, or one naming another resource than the request target when updating or mutating it
 *
 * Any other error is passed on to the error middleware of the surrounding stack.
 *
 * @module
 */

import type { ResourceShape } from "@grafctory/blue/resource";
import { error, type Lazy, type Optional } from "@grafctory/core";
import { immutable } from "@grafctory/core/values";
import { DELETE, GET, HEAD, MethodNotAllowed, NoContent, OPTIONS, PATCH, POST, PUT } from "@grafctory/http";
import type { Template } from "@grafctory/qest/model";
import type { Resource } from "@grafctory/qest/state";
import type { Request, RequestHandler } from "express";
import { create as createHandler } from "./create.js";
import { deleet as deleetHandler } from "./delete.js";
import { JSONType } from "./index.core.js";
import { lookup as lookupHandler } from "./lookup.js";
import { mutate as mutateHandler } from "./mutate.js";
import { update as updateHandler } from "./update.js";


/**
 * The methods a driver may list in its `Allow` header, in the order they are listed.
 */
const Methods: readonly string[] = immutable([
	GET, HEAD,
	POST, PUT, PATCH, DELETE,
	OPTIONS
]);


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Model-driven resource driver.
 *
 * Serves a resource through the HTTP methods enabled on it: its retrieval, the creation of new resources in the
 * collection it holds, its replacement, its partial change and its removal. One driver thus serves containers, items
 * and standalone resources alike, each enabling only the methods its role in the API calls for.
 */
export type Driver = RequestHandler & {

	/**
	 * Enables `GET` and `HEAD`, retrieving the resource.
	 *
	 * The query component of the request selects what to retrieve. It may state a `@grafctory/qest` template, or
	 * form-encoded criteria filtering the collection the resource holds, as a client filtering a list would state
	 * them. An empty query retrieves the default view the shape describes. Localised content is negotiated through the
	 * `Accept-Language` header, as `@grafctory/qest` prescribes. The server `locale` serves requests accepting any
	 * language or stating no such header. Values tagged with no language are served whatever the header states.
	 *
	 * Every response is marked as varying by `Accept-Language`, so that HTTP caches keep each language apart.
	 *
	 * - `200 OK` with the resource as JSON
	 * - `404 Not Found` where the store holds no such resource and the driver is not virtual, or `review` withholds it
	 *
	 * @param hooks Retrieval hooks; if omitted, the shape alone describes what clients may retrieve
	 * @param hooks.model The server template fixing the entries it states and the collection views clients filter
	 *     within; if omitted, the shape alone describes what clients may retrieve, hidden members included. A function
	 *     is called for each request, so the view may depend on the caller, as when scoping a collection to a tenant
	 * @param hooks.review Reviews the retrieved resource before it is served, returning the resource to send, or
	 *     `undefined` to answer `404 Not Found` as if the store held none, as when the caller may not see it
	 *
	 * @returns This driver
	 */
	lookup(hooks?: {

		readonly model?: Template | ((request: Request) => Template)
		readonly review?: (match: Resource, request: Request) => Optional<Resource> | Promise<Optional<Resource>>

	}): Driver

	/**
	 * Enables `POST`, creating a resource from the request body in the collection the resource holds.
	 *
	 * The body is validated against the shape of the collected resources. Where that shape names its resources, the
	 * container alone names the new one. The name comes from the `Slug` header, or is generated where the header is
	 * missing or holds no letter or digit. A body stating an identifier is rejected, so a client cannot place the
	 * resource elsewhere. Resources of a shape that names none are created unnamed.
	 *
	 * - `201 Created` with a `Location` header pointing to the new resource
	 * - `409 Conflict` where the store refuses to create the resource, as when its identifier is taken
	 * - `422 Unprocessable Content` where the body states an identifier
	 *
	 * @param hooks Write hooks
	 * @param hooks.decode Prepares the decoded JSON body of each request before it is validated, so that defaults may
	 *     be filled in or values derived from the request, as when stamping the resource with its author. An identifier
	 *     the hook states is rejected like one stated by the client, since only the container names new resources
	 *
	 * @returns This driver
	 *
	 * @throws {@link !TypeError | TypeError} Where the driver is virtual, or the shape holds no collection ranging over
	 *     resources, or several, so that no single collection can receive the new resources
	 */
	create(hooks?: {

		readonly decode?: (state: unknown, request: Request) => unknown | Promise<unknown>

	}): Driver

	/**
	 * Enables `PUT`, replacing the resource with the request body, validated against the shape.
	 *
	 * The resource keeps the identifier of the request target, so a client cannot redirect the update elsewhere: a
	 * body naming another resource is rejected with `422 Unprocessable Content`, and one naming none is completed.
	 *
	 * - `204 No Content` where the resource is replaced
	 * - `404 Not Found` where the store holds no such resource
	 *
	 * @param hooks Write hooks
	 * @param hooks.decode Prepares the decoded JSON body of each request before it is validated, so that defaults may
	 *     be filled in or values derived from the request, as when stamping the resource with its author
	 *
	 * @returns This driver
	 *
	 * @throws {@link !TypeError | TypeError} Where the driver is virtual
	 */
	update(hooks?: {

		readonly decode?: (state: unknown, request: Request) => unknown | Promise<unknown>

	}): Driver

	/**
	 * Enables `PATCH`, changing the members of the resource the request body states and keeping the others as stored.
	 *
	 * A stated member replaces the stored one whole, and a member set to `null` is deleted. The body is validated
	 * against the shape as a patch, then the resource as changed is validated in its own right. A patch deleting a
	 * required member is thus rejected with `422 Unprocessable Content`, and so is a change breaking a constraint that
	 * binds the stated members to those left out. As with `update()`, the resource keeps the request target identifier.
	 *
	 * Once `PATCH` is enabled, `OPTIONS` responses carry an `Accept-Patch` header naming `application/json`, the only
	 * patch format the driver accepts, so that clients may discover it before sending a patch.
	 *
	 * - `204 No Content` where the resource is changed
	 * - `404 Not Found` where the store holds no such resource
	 *
	 * @param hooks Write hooks
	 * @param hooks.decode Prepares the decoded JSON body of each request before it is validated, so that values may
	 *     be derived from the request, as when stamping the resource with its last editor. A member the hook states
	 *     replaces the stored one, and a member it sets to `null` is deleted, as if the client had stated them
	 *
	 * @returns This driver
	 *
	 * @throws {@link !TypeError | TypeError} Where the driver is virtual
	 */
	mutate(hooks?: {

		readonly decode?: (state: unknown, request: Request) => unknown | Promise<unknown>

	}): Driver

	/**
	 * Enables `DELETE`, removing the resource along with the embedded and captive data the shape ties to it.
	 *
	 * - `204 No Content` where the resource is removed
	 * - `404 Not Found` where the store holds no such resource
	 *
	 * @returns This driver
	 *
	 * @throws {@link !TypeError | TypeError} Where the driver is virtual
	 */
	delete(): Driver

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Creates a resource driver.
 *
 * @param shape The shape of the resource served, possibly deferred to break definition cycles
 * @param opts Driver options; if omitted, the resource is held as it stands
 * @param opts.virtual Whether the resource is derived from the store rather than held in it, as when listing every
 *     instance of a class without a stored container. A virtual resource is served even if the store holds no such
 *     entry. Its collections list every resource of the class their range shape describes, not only those it links
 *     to. Virtual drivers support retrieval only: enabling a write method throws a {@link !TypeError | TypeError}
 *
 * @returns A driver with no method enabled
 */
export function driver(shape: Lazy<ResourceShape>, { virtual = false }: {

	readonly virtual?: boolean

} = {}): Driver {

	// methods are held in a registry the dispatcher reads at request time, Express style, so that a method enabled
	// after the driver is mounted takes effect and enabling a method again replaces its handler

	const handlers = new Map<string, RequestHandler>();

	const allow = () => Methods
		.filter(method => method === HEAD ? handlers.has(GET) : method === OPTIONS || handlers.has(method))
		.join(", ");

	const options = () => handlers.has(PATCH)
		? { "Allow": allow(), "Accept-Patch": JSONType }
		: { "Allow": allow() };

	const dispatcher: RequestHandler = (request, response, next) => {

		const served = handlers.get(request.method === HEAD ? GET : request.method);

		// under use(), the mount path is stripped, leaving "/" for requests addressing the mount path itself

		return handlers.size === 0 || request.path !== "/" ? next()
			: served !== undefined ? served(request, response, next)
				: request.method === OPTIONS ? response.status(NoContent).set(options()).end()
					: response.status(MethodNotAllowed).set("Allow", allow()).end();

	};

	const enable = (method: string, handler: RequestHandler): Driver => {

		handlers.set(method, handler);

		return self;

	};

	// virtual drivers reject write methods before building their handlers, so that the shape checks those handlers
	// run when they are built can't preempt the rejection with a less pertinent error

	const write = (method: string, handler: () => RequestHandler): Driver => virtual
		? error<Driver>(new TypeError("unsupported write on virtual resource"))
		: enable(method, handler());

	const methods: Pick<Driver, "lookup" | "create" | "update" | "mutate" | "delete"> = {

		// the driver option is stated last, so that it can't be overridden by hooks

		lookup: (hooks = {}) => enable(GET, lookupHandler({ shape, ...hooks, virtual })),

		create: (hooks = {}) => write(POST, () => createHandler({ shape, ...hooks })),
		update: (hooks = {}) => write(PUT, () => updateHandler({ shape, ...hooks })),
		mutate: (hooks = {}) => write(PATCH, () => mutateHandler({ shape, ...hooks })),
		delete: () => write(DELETE, () => deleetHandler({ shape }))

	};

	const self: Driver = Object.assign(dispatcher, methods);

	return self;

}
