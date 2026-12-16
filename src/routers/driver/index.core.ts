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
 * Request steps shared by the driver handlers.
 *
 * Gives every method of a driver the same reading of a request. All methods thus agree on the store and base IRI they
 * serve, on the resource a request addresses, and on how its JSON body is read and pinned to that resource. A wrapped
 * handler answers the failures the driver module documents, and passes any other error on to the error middleware.
 *
 * @module
 */

import { error, isObject, isString, type Optional } from "@grafctory/core";
import type { Relay } from "@grafctory/core/relay";
import { resolve } from "@grafctory/core/resource";
import { type Trace, TraceError } from "@grafctory/core/trace";
import { BadRequest, UnprocessableContent, UnsupportedMediaType } from "@grafctory/http";
import type { Store, StoreScope } from "@grafctory/keep";
import { decodePatch, decodeResource } from "@grafctory/qest/state";
import type { Request, RequestHandler, Response } from "express";
import { text } from "node:stream/consumers";
import { BaseSetting, ScopeSetting, StoreSetting } from "../../index.core.js";


/**
 * The media type request and response bodies are exchanged in, and the only patch format drivers accept.
 */
export const JSONType = "application/json";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A hook preparing the decoded JSON body of a request before it is validated.
 */
export type Decoder = (state: unknown, request: Request) => unknown | Promise<unknown>


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Wraps a request handler, answering the failures it is responsible for and passing on every other error.
 */
export function handler(serve: (request: Request, response: Response) => Promise<void>): RequestHandler {

	return (request, response, next) => serve(request, response).catch(cause =>
		cause instanceof Rejection ? reply(response, cause.status, cause.body, cause.headers)
			: cause instanceof TraceError ? reply(response, UnprocessableContent, cause.cause)
				: cause instanceof RangeError ? reply(response, UnprocessableContent, cause.message)
					: next(cause)
	);

}


/**
 * Retrieves the store the application serving a request was created with.
 *
 * @throws {@link !Error | Error} Where the application was created with no store
 */
export function storage(request: Request): Store {

	const store: undefined | Store = request.app.get(StoreSetting);

	return store ?? error(new Error("undefined application store"));

}

/**
 * Retrieves the base IRI that client IRIs are relative to: the server `base`, or else the request scheme and host.
 */
export function base(request: Request): string {

	const server: unknown = request.app.get(BaseSetting);

	return isString(server) ? server : `${request.protocol}://${request.get("host")}`;

}

/**
 * Retrieves the bounds that route and client templates are held to. They are the server `scope`, or the empty scope if
 * the application was created without one. The empty scope admits only bare retrieval. The `locale` of the bounds
 * serves requests whose `Accept-Language` header accepts any language, or is missing.
 */
export function scope(request: Request): StoreScope {

	const server: undefined | StoreScope = request.app.get(ScopeSetting);

	return server ?? {};

}


/**
 * Identifies the resource a request addresses: an absolute IRI with no query, resolved against {@link base}.
 */
export function target(request: Request): string {

	const $base = base(request);

	return resolve($base, new URL(request.originalUrl, $base).pathname);

}

/**
 * Reads the JSON body of a request, reusing one already parsed by an upstream middleware, with its root-relative
 * IRIs resolved against the {@link base} of the request, so that hooks and validation only ever see absolute IRIs.
 */
export async function body(request: Request, decode?: Decoder): Promise<unknown> {

	return read(request, decodeResource, "Accept", decode);

}

/**
 * Reads the JSON body of a `PATCH` request as a patch, as {@link body} reads a resource. Unlike a resource, a patch
 * keeps the members it sets to `null`, since they mark the stored members to delete.
 */
export async function delta(request: Request, decode?: Decoder): Promise<unknown> {

	return read(request, decodePatch, "Accept-Patch", decode);

}

/**
 * Pins a body to the resource a request addresses, so that a client cannot redirect a write elsewhere. A body stating
 * no identifier is completed with the request target, and one naming another resource is rejected.
 *
 * @throws {@link !RangeError | RangeError} Where the body names a resource other than the request target
 */
export function pin(state: unknown, id: Optional<string>, entry: string): unknown {

	return !isObject(state) || id === undefined || state[id] === entry ? state
		: !(id in state) ? { ...state, [id]: entry }
			: error(new RangeError(`mismatched resource identifier <${JSON.stringify(state[id])}>`));

}

/**
 * Runs a decoding task, turning any failure into a `400 Bad Request` rejection.
 */
export function decoding<T>(task: () => T): T {

	try {
		return task();
	} catch ( cause ) {
		throw new Rejection(BadRequest, message(cause));
	}

}

/**
 * Unwraps a validation relay, turning a violation trace into a `422 Unprocessable Content` rejection.
 */
export function checked<T>(relay: Relay<{ readonly value: T, readonly trace: Optional<Trace> }>): T {

	return relay({
		value: value => value,
		trace: trace => error(new Rejection(UnprocessableContent, trace))
	});

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * A request failure answered by the handler itself rather than by the surrounding stack.
 */
class Rejection extends Error {

	constructor(
		readonly status: number,
		readonly body?: unknown,
		readonly headers: Readonly<Record<string, string>> = {}
	) {

		super(`rejected request <${status}>`);

	}

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Answers a request with a status, an optional JSON body and optional headers.
 */
function reply(response: Response, status: number, body?: unknown, headers: Readonly<Record<string, string>> = {}) {

	return body === undefined
		? response.status(status).set(headers).end()
		: response.status(status).set(headers).json(body);

}

/**
 * Reads the JSON body of a request through a parser, then through the decoding hook. A body not stated as JSON is
 * rejected with a `415 Unsupported Media Type` response. The response names the accepted media type in the given
 * header, so that the client learns which format to send instead, and an unparsable body is rejected with a `400`.
 */
async function read(
	request: Request,
	parse: (json: string, opts: { readonly base: string, readonly lenient: boolean }) => unknown,
	header: string,
	decode: Decoder = state => state
): Promise<unknown> {

	return !request.is(JSONType) ? Promise.reject(new Rejection(UnsupportedMediaType, undefined, { [header]: JSONType }))
		: (request.body !== undefined ? Promise.resolve(JSON.stringify(request.body)) : text(request))
			.then(json => parse(json, { base: base(request), lenient: true }))
			.catch(cause => Promise.reject(new Rejection(BadRequest, message(cause))))
			.then(state => decode(state, request));

}

/**
 * Retrieves the message of a thrown value.
 */
function message(cause: unknown): string {

	return cause instanceof Error ? cause.message : String(cause);

}
