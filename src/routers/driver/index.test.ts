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

import { integer } from "@grafctory/blue/number";
import { reference } from "@grafctory/blue/reference";
import { id, multiple, optional, required, resource } from "@grafctory/blue/resource";
import { string } from "@grafctory/blue/string";
import { isObject } from "@grafctory/core";
import { TraceError } from "@grafctory/core/trace";
import {
	BadRequest,
	Conflict,
	Created,
	DELETE,
	HEAD,
	InternalServerError,
	MethodNotAllowed,
	NoContent,
	NotFound,
	OK,
	OPTIONS,
	PATCH,
	POST,
	PUT,
	UnprocessableContent,
	UnsupportedMediaType
} from "@grafctory/http";
import type { Store, StoreScope } from "@grafctory/keep";
import { encodeTemplate, type Template } from "@grafctory/qest/model";
import express, { type RequestHandler } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, type Mock, vi } from "vitest";
import { BaseSetting, ScopeSetting, StoreSetting } from "../../index.core.js";
import { populate } from "./_blue/populate.js";
import { create, slug } from "./create.js";
import { deleet } from "./delete.js";
import { driver, type Driver } from "./index.js";
import { lookup } from "./lookup.js";
import { mutate } from "./mutate.js";
import { update } from "./update.js";


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const base = "https://data.example.com/v1/";


/**
 * Admits any nesting, page and aggregate, for tests that exercise anything but the scope.
 */
const open: StoreScope = { depth: Infinity, limit: Infinity, stats: true };

const Product = resource({
	id: id(),
	name: required(string()),
	price: optional(integer())
});

const Products = resource({
	id: id(),
	label: optional(string()),
	tags: multiple(string()),
	members: multiple(reference(Product))
});


/**
 * Creates a store stub, every method resolving to nothing unless overridden.
 */
function stub(overrides: Partial<Record<keyof Store, Mock>> = {}): Store {

	const store: Readonly<Record<string, unknown>> = {
		lookup: resolving(undefined),
		create: resolving(undefined),
		update: resolving(undefined),
		mutate: resolving(undefined),
		delete: resolving(undefined),
		insert: vi.fn(async () => { throw new Error("unexpected insert"); }),
		remove: vi.fn(async () => { throw new Error("unexpected remove"); }),
		observe: vi.fn(() => () => {}),
		execute: vi.fn(async (task: (client: unknown) => unknown) => task(store)),
		close: vi.fn(async () => {}),
		...overrides
	};

	return store as unknown as Store; // ;(cast) test mock: a Vitest mock cannot implement the generic store methods

}

/**
 * Creates a store method stub resolving to a fixed value, recording the requests it receives.
 */
function resolving(value: unknown) {

	return vi.fn(async (_request: Record<string, unknown>, _scope?: Record<string, unknown>) => value);

}

/**
 * Creates a store method stub rejecting with a fixed error.
 */
function rejecting(error: Error) {

	return vi.fn(async (_request: Record<string, unknown>) => { throw error; });

}

/**
 * Creates a store method stub resolving to the entry of the request it receives, as a successful write does.
 */
function acknowledging() {

	return vi.fn(async ({ entry }: Record<string, unknown>) => entry);

}

/**
 * Mounts a handler on an application created with a store and an open scope, and started with an optional base.
 */
function mounted(handler: RequestHandler, store: Store, base?: string): RequestHandler {

	return express().set(StoreSetting, store).set(ScopeSetting, open).set(BaseSetting, base).use(handler);

}

/**
 * Serves a single request through a handler, returning the response and the origin the request was addressed to;
 * handlers not {@link mounted} on an application of their own are served over a stub store with an open scope.
 */
async function serve(handler: RequestHandler, path: string, request: RequestInit = {}) {

	const server: Server = express().set(StoreSetting, stub()).set(ScopeSetting, open).use(handler).listen(0);

	await new Promise(resolve => server.once("listening", resolve));

	const origin = `http://localhost:${(server.address() as AddressInfo).port}`; // ;(cast) bound to a TCP port

	try {

		return { origin, response: await fetch(`${origin}${path}`, request) };

	} finally {

		await new Promise(resolve => server.close(resolve));

	}

}

/**
 * Builds a JSON request with the given method and body, stated verbatim where it is a string.
 */
function json(method: string, body: unknown, headers: Record<string, string> = {}): RequestInit {

	return {
		method,
		headers: { "Content-Type": "application/json", ...headers },
		body: typeof body === "string" ? body : JSON.stringify(body)
	};

}


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

describe("driver()", () => {

	/**
	 * Creates a store stub resolving every operation to a successful outcome.
	 */
	function fulfilling(): Store {

		return stub({
			lookup: resolving({ id: "x" }),
			create: resolving("http://localhost/products/x"),
			update: acknowledging(),
			mutate: acknowledging(),
			delete: acknowledging()
		});

	}

	/**
	 * Serves a request through an application, returning the response alone.
	 */
	async function fetching(app: express.Express, path: string, request: RequestInit = {}) {

		return (await serve(app, path, request)).response;

	}

	/**
	 * Serves a request through a handler mounted on a path over a fulfilling store, addressed by default to the mount
	 * path itself, or else to the given target, as when a test checks that requests for nested paths pass through.
	 */
	async function routed(handler: RequestHandler, path: string, request: RequestInit = {}, target: string = path) {

		return fetching(express().set(StoreSetting, fulfilling()).use(path, handler), target, request);

	}

	describe("enabled methods", () => {

		it.each<[string, () => Driver, RequestInit, number]>([
			["lookups", () => driver(Products).lookup(), {}, OK],
			["creations", () => driver(Products).create(), json(POST, { name: "widget" }), Created],
			["updates", () => driver(Product).update(), json(PUT, { name: "widget" }), NoContent],
			["mutations", () => driver(Product).mutate(), json(PATCH, { name: "widget" }), NoContent],
			["deletions", () => driver(Product).delete(), { method: DELETE }, NoContent]
		])("serves enabled %s", async (_, route, request, status) => {

			expect((await routed(route(), "/products/", request)).status).toBe(status);

		});

		it("serves the resource as JSON to lookups", async () => {

			expect(await (await routed(driver(Products).lookup(), "/products/")).json()).toEqual({ id: "x" });

		});

		it("serves HEAD requests bodiless through lookups", async () => {

			const response = await routed(driver(Products).lookup(), "/products/", { method: HEAD });

			expect(response.status).toBe(OK);
			expect(await response.text()).toBe("");

		});

		it("serves every method enabled on the same driver", async () => {

			const route = driver(Products).lookup().create().update().mutate().delete();

			expect((await routed(route, "/products/")).status).toBe(OK);
			expect((await routed(route, "/products/", json(POST, { name: "widget" }))).status).toBe(Created);
			expect((await routed(route, "/products/", json(PUT, { label: "products" }))).status).toBe(NoContent);
			expect((await routed(route, "/products/", json(PATCH, { label: "products" }))).status).toBe(NoContent);
			expect((await routed(route, "/products/", { method: DELETE })).status).toBe(NoContent);

		});

		it("serves deferred shapes", async () => {

			expect((await routed(driver(() => Products).lookup(), "/products/")).status).toBe(OK);

		});

		it("replaces the options of methods enabled again", async () => {

			const response = await routed(
				driver(Products)
					.lookup({ review: () => ({ first: true }) })
					.lookup({ review: () => ({ second: true }) }),
				"/products/"
			);

			expect(await response.json()).toEqual({ second: true });

		});

		it("serves methods enabled after mounting", async () => {

			const route = driver(Products).lookup();

			const app = express().set(StoreSetting, fulfilling()).use("/products/", route);

			route.create();

			expect((await fetching(app, "/products/", json(POST, { name: "widget" }))).status).toBe(Created);

		});

		it("rejects creations on shapes holding no collection of resources", async () => {

			expect(() => driver(Product).create()).toThrow(TypeError);

		});

	});

	describe("OPTIONS requests", () => {

		it.each<[string, () => Driver, string]>([
			["lookups", () => driver(Products).lookup(), "GET, HEAD, OPTIONS"],
			["creations", () => driver(Products).create(), "POST, OPTIONS"],
			["lookups and creations", () => driver(Products).create().lookup(), "GET, HEAD, POST, OPTIONS"],
			["lookups, updates and deletions", () => driver(Product).delete().update().lookup(),
				"GET, HEAD, PUT, DELETE, OPTIONS"
			],
			["lookups and mutations", () => driver(Product).mutate().lookup(), "GET, HEAD, PATCH, OPTIONS"],
			["every method", () => driver(Products).lookup().create().update().mutate().delete(),
				"GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS"
			]
		])("answers with the methods enabled on drivers enabling %s", async (_, route, allow) => {

			const response = await routed(route(), "/products/", { method: OPTIONS });

			expect(response.status).toBe(NoContent);
			expect(response.headers.get("Allow")).toBe(allow);

		});

		it("advertises JSON patches on drivers enabling mutations", async () => {

			const response = await routed(driver(Product).lookup().mutate(), "/products/", { method: OPTIONS });

			expect(response.headers.get("Accept-Patch")).toBe("application/json");

		});

		it("advertises no patch format on drivers not enabling mutations", async () => {

			const response = await routed(driver(Product).lookup().update(), "/products/", { method: OPTIONS });

			expect(response.headers.has("Accept-Patch")).toBe(false);

		});

	});

	describe("methods not enabled", () => {

		it.each<[string, () => Driver, RequestInit]>([
			[DELETE, () => driver(Products).lookup(), { method: DELETE }],
			[POST, () => driver(Product).lookup(), json(POST, { name: "widget" })],
			[PATCH, () => driver(Product).lookup(), json(PATCH, { name: "widget" })]
		])("rejects %s with the methods enabled", async (_, route, request) => {

			const response = await routed(route(), "/products/", request);

			expect(response.status).toBe(MethodNotAllowed);
			expect(response.headers.get("Allow")).toBe("GET, HEAD, OPTIONS");

		});

	});

	describe("virtual drivers", () => {

		/**
		 * Serves a lookup through a driver over a stub store, returning the store request it issued.
		 */
		async function lookup(route: RequestHandler) {

			const store = fulfilling();

			await fetching(express().set(StoreSetting, store).use("/products/", route), "/products/");

			return vi.mocked(store.lookup).mock.calls[0]?.[0];

		}

		it("issues virtual lookups", async () => {

			expect(await lookup(driver(Products, { virtual: true }).lookup())).toMatchObject({ virtual: true });

		});

		it.each<[string, () => Driver]>([
			["no options", () => driver(Products)],
			["held options", () => driver(Products, { virtual: false })]
		])("issues held lookups with %s", async (_, route) => {

			expect((await lookup(route().lookup()))?.virtual).toBeFalsy();

		});

		it("ignores virtual flags stated as lookup hooks", async () => {

			// @ts-expect-error virtual is a driver option, not a lookup hook
			const route = driver(Products).lookup({ virtual: true });

			expect((await lookup(route))?.virtual).toBeFalsy();

		});

		it("accepts options computed at runtime", async () => {

			const opts: Parameters<typeof driver>[1] = { virtual: true };

			expect(await lookup(driver(Products, opts).lookup())).toMatchObject({ virtual: true });

		});

		it.each<[string, (route: Driver) => Driver]>([
			["creations", route => route.create()],
			["updates", route => route.update()],
			["mutations", route => route.mutate()],
			["deletions", route => route.delete()]
		])("rejects %s", async (_, enable) => {

			expect(() => enable(driver(Products, { virtual: true }))).toThrow(TypeError);

		});

	});

	describe("mount path", () => {

		it.each([
			["/products/", "/products/"],
			["/products/", "/products"],
			["/products", "/products"],
			["/products", "/products/"]
		])("serves a driver mounted on %s when requested as %s", async (path, target) => {

			expect((await routed(driver(Products).lookup(), path, {}, target)).status).toBe(OK);

		});

		it("passes on requests where no method is enabled", async () => {

			expect((await routed(driver(Products), "/products/")).status).toBe(NotFound);

		});

		it("passes on requests below its mount path", async () => {

			expect((await routed(driver(Products).lookup(), "/products/", {}, "/products/1")).status).toBe(NotFound);

		});

		it("leaves requests below its mount path to the routes mounted there", async () => {

			const app = express()
				.set(StoreSetting, fulfilling())
				.use("/products/", driver(Products).lookup())
				.use("/products/:id", driver(Product).delete());

			expect((await fetching(app, "/products/1", { method: DELETE })).status).toBe(NoContent);

		});

	});

	describe("settings", () => {

		it("serves the store the application was created with", async () => {

			const store = fulfilling();

			await fetching(express()
				.set(StoreSetting, store)
				.use("/products/1", driver(Product).delete()), "/products/1", { method: DELETE }
			);

			expect(vi.mocked(store.delete)).toHaveBeenCalledOnce();

		});

		it("passes on requests to applications created with no store", async () => {

			const response = await fetching(
				express().set(StoreSetting, undefined).use("/products/1", driver(Product).delete()),
				"/products/1",
				{ method: DELETE }
			);

			expect(response.status).toBe(InternalServerError);

		});

		it("resolves request paths against the base the server was started with", async () => {

			const store = fulfilling();

			await fetching(express()
				.set(StoreSetting, store)
				.set(BaseSetting, "https://data.example.com/v1/")
				.use("/products/1", driver(Product).delete()), "/products/1", { method: DELETE }
			);

			expect(vi.mocked(store.delete).mock.calls[0]?.[0]).toMatchObject({
				entry: "https://data.example.com/products/1"
			});

		});

	});

});


////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

describe("lookup()", () => {

	const model = { label: {}, members: { name: {} } };


	describe("templates", () => {

		it("retrieves the expanded server template where the query is empty", async () => {

			const mock = resolving({ id: "x", label: "products" });

			const { origin, response } = await serve(
				mounted(lookup({ shape: Products, model }), stub({ lookup: mock })),
				"/products/"
			);

			expect(response.status).toBe(OK);
			expect(await response.json()).toEqual({ id: "x", label: "products" });

			expect(mock.mock.calls[0]?.[0]).toEqual({
				entry: `${origin}/products/`,
				shape: Products,
				model: populate(Products, {}, model)
			});

		});

		it("populates client templates within the server template, addressing the target with no query", async () => {

			const mock = resolving({ id: "x" });

			const template = encodeTemplate({ members: { name: {}, "#": 5 } }, { format: "url" });

			const { origin } = await serve(
				mounted(lookup({ shape: Products, model }), stub({ lookup: mock })),
				`/products/?${template}`
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({
				entry: `${origin}/products/`,
				model: populate(Products, { members: { name: {}, "#": 5 } }, model)
			});

		});

		it("applies form data to the collection within the server template", async () => {

			const Catalog = resource({ id: id(), label: optional(string()), members: multiple(reference(Product)) });
			const bounds = { members: { ">=price": 10 } };

			const mock = resolving({ id: "x" });

			await serve(
				mounted(lookup({ shape: Catalog, model: bounds }), stub({ lookup: mock })),
				"/products/?~name=axel"
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({
				model: { members: { "~name": "axel", ">=price": 10 } }
			});

		});

		it("computes the server template for each request", async () => {

			const mock = resolving({ id: "x" });

			await serve(
				mounted(lookup({
					shape: Products,
					model: (request): Template => ({ members: { "#": request.get("X-View") === "short" ? 5 : 50 } })
				}), stub({ lookup: mock })),
				"/products/",
				{ headers: { "X-View": "short" } }
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ model: { members: { "#": 5 } } });

		});

		it.each([
			["held", undefined],
			["virtual", true]
		])("forwards %s lookups to the store", async (_, virtual) => {

			const mock = resolving({ id: "x" });

			await serve(mounted(lookup({ shape: Products, virtual }), stub({ lookup: mock })), "/products/");

			expect(mock.mock.calls[0]?.[0].virtual).toBe(virtual);

		});

		it("reports form data on shapes holding several collections", async () => {

			const { response } = await serve(lookup({ shape: Products }), "/products/?~name=axel");

			expect(response.status).toBe(BadRequest);

		});

		it("reports malformed queries", async () => {

			const { response } = await serve(lookup({ shape: Products }), "/products/?bogus");

			expect(response.status).toBe(BadRequest);

		});

		it("retrieves hidden members the client template names", async () => {

			const Catalog = resource({ id: id(), secret: optional(string(), { hidden: true }) });

			const mock = resolving({ id: "x" });

			await serve(
				mounted(lookup({ shape: Catalog }), stub({ lookup: mock })),
				`/products/?${encodeTemplate({ secret: {} }, { format: "url" })}`
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ model: { secret: {} } });

		});

		it("reports client templates naming undeclared members with the violation trace", async () => {

			const template = encodeTemplate({ label: {}, unknown: {} }, { format: "url" });

			const { response } = await serve(lookup({ shape: Products }), `/products/?${template}`);

			expect(response.status).toBe(UnprocessableContent);
			expect(await response.json()).toBeDefined();

		});

		it("reports client entries conflicting with the server template", async () => {

			const template = encodeTemplate({ members: { "count=count:": {} } }, { format: "url" });

			const { response } = await serve(lookup({ shape: Products, model }), `/products/?${template}`);

			expect(response.status).toBe(UnprocessableContent);

		});

	});

	describe("scope", () => {

		const Offer = resource({ id: id(), product: optional(reference(Product)) });

		const aggregate: Template = { members: { "n=count:name": {} } };

		/**
		 * Serves a lookup through an application created with a given scope, or with none, with an optional template.
		 */
		async function scoped(handler: RequestHandler, scope: undefined | StoreScope, template?: Template) {

			const mock = resolving({ id: "x" });
			const query = template === undefined ? "" : `?${encodeTemplate(template, { format: "url" })}`;

			const { response } = await serve(
				express().set(StoreSetting, stub({ lookup: mock })).set(ScopeSetting, scope).use(handler),
				`/products/${query}`
			);

			return { response, mock };

		}

		it("serves bare retrieval on an unscoped server", async () => {

			const { response } = await scoped(lookup({ shape: Offer }), undefined, { id: {}, product: {} });

			expect(response.status).toBe(OK);

		});

		it.each([
			["nested", Offer, { product: { name: {} } }, undefined],
			["collection", Products, { members: { "#": 5 } }, undefined],
			["nested", Offer, { product: { name: {} } }, { depth: 0 }],
			["collection", Products, { members: { "#": 5 } }, { limit: 0 }]
		])("refuses %s client templates on scope %o", async (_, shape, template, scope) => {

			const { response, mock } = await scoped(lookup({ shape }), scope, template);

			expect(response.status).toBe(UnprocessableContent);
			expect(mock).not.toHaveBeenCalled();

		});

		it.each([
			["nested", Offer, { product: { name: {} } }],
			["collection", Products, { members: { "#": 5 } }]
		])("admits %s client templates on a server with unbounded scope", async (_, shape, template) => {

			const { response } = await scoped(lookup({ shape }), open, template);

			expect(response.status).toBe(OK);

		});

		it("refuses aggregate client templates on a server not admitting stats", async () => {

			const { response, mock } = await scoped(
				lookup({ shape: Products }), { depth: Infinity, limit: Infinity }, aggregate
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(mock).not.toHaveBeenCalled();

		});

		it("admits aggregate client templates on a server admitting stats", async () => {

			const { response } = await scoped(lookup({ shape: Products }), open, aggregate);

			expect(response.status).toBe(OK);

		});

		it.each([
			["nested", Offer, { product: { name: {} } }],
			["collection", Products, { members: { name: {} } }]
		])("refuses bare requests to %s server templates on an unscoped server", async (_, shape, model) => {

			const { response, mock } = await scoped(lookup({ shape, model }), undefined);

			expect(response.status).toBe(UnprocessableContent);
			expect(mock).not.toHaveBeenCalled();

		});

		it.each([
			["nested", Offer, { product: { name: {} } }],
			["collection", Products, { members: { name: {} } }]
		])("serves bare requests to %s server templates within the scope", async (_, shape, model) => {

			const { response } = await scoped(lookup({ shape, model }), { depth: 1, limit: 10 });

			expect(response.status).toBe(OK);

		});

		it("holds the store to the server scope", async () => {

			const { mock } = await scoped(
				lookup({ shape: Products }), { limit: 10, depth: 3 }, { members: { name: {}, "#": 5 } }
			);

			expect(mock.mock.calls[0]?.[1]).toMatchObject({ limit: 10, depth: 3 });

		});

		it("reports templates exceeding the server scope with the violation trace", async () => {

			const { response, mock } = await scoped(
				lookup({ shape: Products }), { limit: 10 }, { members: { name: {}, "#": 100 } }
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(await response.json()).toBeDefined();
			expect(mock).not.toHaveBeenCalled();

		});

	});

	describe("locales", () => {

		/**
		 * Serves a lookup stating an optional Accept-Language header through an application created with an optional
		 * server locale, returning the response and the scope the store was held to.
		 */
		async function negotiated(language?: string, locale?: StoreScope["locale"]) {

			const mock = resolving({ id: "x" });

			const { response } = await serve(
				express().set(StoreSetting, stub({ lookup: mock })).set(ScopeSetting, { ...open, locale }).use(
					lookup({ shape: Products })
				),
				"/products/",
				language === undefined ? {} : { headers: { "Accept-Language": language } }
			);

			return { response, scope: mock.mock.calls[0]?.[1] };

		}

		it.each<[string, undefined | string, StoreScope["locale"], readonly string[]]>([
			["negotiates locales through the Accept-Language header", "fr;q=0.5, en", undefined, ["en", "fr", "und"]],
			["derives the language priority as the Qest negotiation example prescribes",
				"sr-Cyrl-RS, de-AT;q=0.9, *;q=0.5, it;q=0", ["fr", "es"], ["sr-Cyrl", "de", "fr", "es", "und"]
			],
			["falls back to language-neutral content alone where any language is accepted without a server locale",
				"*", undefined, ["und"]
			],
			["treats a missing Accept-Language header as accepting any language", undefined, ["it", "en"],
				["it", "en", "und"]
			],
			["expands the any-language wildcard to the server locale in priority order", "en;q=0.67, *;q=0.33", ["it"],
				["en", "it", "und"]
			],
			["reduces language ranges to language and script", "en-US, zh-Hant-TW;q=0.9, fr-*;q=0.8", undefined,
				["en", "zh-Hant", "fr", "und"]
			],
			["drops duplicates and ranges with other wildcard placements",
				"en-US, en-GB;q=0.9, *-US;q=0.8, en-*-US;q=0.7", undefined, ["en", "und"]
			],
			["prefers the Accept-Language header over the server locale", "fr", ["it"], ["fr", "und"]]
		])("%s", async (_, language, locale, expected) => {

			expect((await negotiated(language, locale)).scope).toMatchObject({ locale: expected });

		});

		it.each([
			["the request names a language", "fr"],
			["the request names no language", undefined]
		])("marks responses as varying by Accept-Language where %s", async (_, language) => {

			expect((await negotiated(language)).response.headers.get("Vary")).toMatch(/\bAccept-Language\b/);

		});

	});

	describe("IRIs", () => {

		it("resolves request paths against the base", async () => {

			const mock = resolving({ id: "x" });

			await serve(mounted(lookup({ shape: Products }), stub({ lookup: mock }), base), "/products/");

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ entry: "https://data.example.com/products/" });

		});

		it("relativizes IRIs against the base", async () => {

			const mock = resolving({
				id: "https://data.example.com/products/",
				members: [{ id: "https://data.example.com/products/1" }, { id: "https://other.example.com/products/2" }]
			});

			const { response } = await serve(
				mounted(lookup({ shape: Products }), stub({ lookup: mock }), base),
				"/products/"
			);

			expect(await response.json()).toEqual({
				id: "/products/",
				members: [{ id: "/products/1" }, { id: "https://other.example.com/products/2" }]
			});

		});

		it("relativizes IRIs against the request origin where no base is given", async () => {

			const mock = vi.fn(async ({ entry }: Record<string, unknown>) => ({ id: entry }));

			const { response } = await serve(
				mounted(lookup({ shape: Products }), stub({ lookup: mock })),
				"/products/"
			);

			expect(await response.json()).toEqual({ id: "/products/" });

		});

	});

	describe("review", () => {

		it.each([
			["synchronous", (match: object) => ({ ...match, reviewed: true })],
			["asynchronous", async (match: object) => ({ ...match, reviewed: true })]
		])("serves the resource returned by %s reviews", async (_, review) => {

			const { response } = await serve(
				mounted(lookup({ shape: Products, review }), stub({ lookup: resolving({ id: "x" }) })),
				"/products/"
			);

			expect(await response.json()).toEqual({ id: "x", reviewed: true });

		});

		it("relativizes IRIs in the reviewed resource against the base", async () => {

			const { response } = await serve(
				mounted(lookup({
					shape: Products,
					review: match => ({ ...match, related: "https://data.example.com/products/1" })
				}), stub({ lookup: resolving({ id: "https://data.example.com/products/" }) }), base),
				"/products/"
			);

			expect(await response.json()).toEqual({ id: "/products/", related: "/products/1" });

		});

		it("accepts only reviews returning resources", async () => {

			// @ts-expect-error reviews return a resource or nothing
			expect(() => lookup({ shape: Products, review: () => ["x"] })).not.toThrow();

		});

		it("reports resources the review withholds", async () => {

			const { response } = await serve(
				mounted(lookup({ shape: Products, review: () => undefined }), stub({ lookup: resolving({ id: "x" }) })),
				"/products/"
			);

			expect(response.status).toBe(NotFound);

		});

	});

	it("reports missing resources", async () => {

		const { response } = await serve(lookup({ shape: Products }), "/products/");

		expect(response.status).toBe(NotFound);

	});

});

describe("create()", () => {

	/**
	 * Creates a creation stub resolving to the identifier of the state it receives.
	 */
	function echoing() {

		return vi.fn(async ({ state }: Record<string, unknown>) => isObject(state) ? state.id : undefined);

	}


	describe("identifiers", () => {

		it("creates resources named after the Slug header", async () => {

			const mock = echoing();

			const { origin, response } = await serve(
				mounted(create({ shape: Products }), stub({ create: mock })),
				"/products/",
				json(POST, { name: "widget" }, { Slug: "New Widget" })
			);

			expect(response.status).toBe(Created);
			expect(response.headers.get("Location")).toBe("/products/new-widget");

			expect(mock.mock.calls[0]?.[0]).toEqual({
				entry: `${origin}/products/`,
				shape: Products,
				model: { members: {} },
				state: { id: `${origin}/products/new-widget`, name: "widget" }
			});

		});

		it.each<[string, Record<string, string>]>([
			["no Slug header is given", {}],
			["the Slug header holds no letter or digit", { Slug: " -!? " }]
		])("generates identifiers where %s", async (_, headers) => {

			const mock = echoing();

			const { origin } = await serve(
				mounted(create({ shape: Products }), stub({ create: mock })),
				"/products/",
				json(POST, { name: "widget" }, headers)
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({
				state: { id: expect.stringMatching(new RegExp(`^${origin}/products/[-0-9a-f]{36}$`)) }
			});

		});

		it("leaves resources unnamed where their shape names none", async () => {

			const Note = resource({ text: required(string()) });
			const Notes = resource({ id: id(), members: multiple(reference(Note)) });

			const mock = acknowledging();

			await serve(
				mounted(create({ shape: Notes }), stub({ create: mock })),
				"/notes/",
				json(POST, { text: "memo" }, { Slug: "ignored" })
			);

			expect(mock.mock.calls[0]?.[0]?.state).toEqual({ text: "memo" });

		});

		it.each<[string, unknown]>([
			["inside the container", "/products/kept"],
			["outside the container", "/elsewhere/x"],
			["on another host", "https://other.example.com/x"],
			["that are no IRI", 123]
		])("reports identifiers stated by the body %s", async (_, identifier) => {

			const mock = echoing();

			const { response } = await serve(
				mounted(create({ shape: Products }), stub({ create: mock })),
				"/products/",
				json(POST, { name: "widget", id: identifier }, { Slug: "ignored" })
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(mock).not.toHaveBeenCalled();

		});

		it("reports identifiers stated by the decoding hook", async () => {

			const mock = echoing();

			const { response } = await serve(
				mounted(create({
					shape: Products,
					decode: state => isObject(state) ? { ...state, id: "/products/decoded" } : state
				}), stub({ create: mock })),
				"/products/",
				json(POST, { name: "widget" }, { Slug: "ignored" })
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(mock).not.toHaveBeenCalled();

		});

		it("quotes rejected identifiers as JSON", async () => {

			const { response } = await serve(
				mounted(create({
					shape: Products,
					decode: state => isObject(state) ? { ...state, id: { x: 1 } } : state
				}), stub({ create: echoing() })),
				"/products/",
				json(POST, { name: "widget" }, { Slug: "ignored" })
			);

			expect(await response.json()).toBe(`unexpected resource identifier <{"x":1}>`);

		});

		it("names resources resolving against the base, locating them root-relative to it", async () => {

			const mock = echoing();

			const { response } = await serve(
				mounted(create({ shape: Products }), stub({ create: mock }), base),
				"/products/",
				json(POST, { name: "widget" }, { Slug: "New Widget" })
			);

			expect(response.headers.get("Location")).toBe("/products/new-widget");

			expect(mock.mock.calls[0]?.[0]).toMatchObject({
				entry: "https://data.example.com/products/",
				state: { id: "https://data.example.com/products/new-widget" }
			});

		});

		it("locates resources outside the base by their absolute IRI", async () => {

			const { response } = await serve(
				mounted(
					create({ shape: Products }),
					stub({ create: resolving("https://other.example.com/products/x") }),
					base
				),
				"/products/",
				json(POST, { name: "widget" })
			);

			expect(response.headers.get("Location")).toBe("https://other.example.com/products/x");

		});

	});

	describe("bodies", () => {

		const Item = resource({ id: id(), name: required(string()), related: multiple(reference(Product)) });
		const Items = resource({ id: id(), members: multiple(reference(Item)) });


		it("resolves body IRIs against the base before decoding", async () => {

			const mock = echoing();
			const decode = vi.fn((state: unknown) => state);

			await serve(
				mounted(create({ shape: Items, decode }), stub({ create: mock }), base),
				"/products/",
				json(POST, { name: "widget", related: ["/products/1"] })
			);

			expect(decode.mock.calls[0]?.[0]).toEqual({
				name: "widget",
				related: ["https://data.example.com/products/1"]
			});

			expect(mock.mock.calls[0]?.[0]).toMatchObject({
				state: { related: ["https://data.example.com/products/1"] }
			});

		});

		it("resolves body IRIs against the request origin where no base is given", async () => {

			const mock = echoing();

			const { origin } = await serve(
				mounted(create({ shape: Items }), stub({ create: mock })),
				"/products/",
				json(POST, { name: "widget", related: ["/products/1"] })
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ state: { related: [`${origin}/products/1`] } });

		});

		it("reuses bodies parsed by an upstream JSON parser, resolving their IRIs against the base", async () => {

			const mock = echoing();

			await serve(
				express()
					.set(StoreSetting, stub({ create: mock }))
					.set(BaseSetting, base)
					.use(express.json())
					.use(create({ shape: Items })),
				"/products/",
				json(POST, { name: "widget", related: ["/products/1"] }, { Slug: "x" })
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({
				state: { name: "widget", related: ["https://data.example.com/products/1"] }
			});

		});

		it("decodes bodies before validation, awaiting asynchronous hooks", async () => {

			const mock = echoing();

			await serve(
				mounted(create({
					shape: Products,
					decode: async state => isObject(state) ? { ...state, name: "default" } : state
				}), stub({ create: mock })),
				"/products/",
				json(POST, {}, { Slug: "x" })
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ state: { name: "default" } });

		});

		it("reports bodies not stated as JSON, accepting JSON", async () => {

			const { response } = await serve(create({ shape: Products }), "/products/", {
				method: POST,
				headers: { "Content-Type": "text/plain" },
				body: "widget"
			});

			expect(response.status).toBe(UnsupportedMediaType);
			expect(response.headers.get("Accept")).toBe("application/json");

		});

		it("reports malformed JSON bodies", async () => {

			const { response } = await serve(create({ shape: Products }), "/products/", json(POST, "{ name"));

			expect(response.status).toBe(BadRequest);

		});

		it("reports invalid bodies with the violation trace", async () => {

			const { response } = await serve(create({ shape: Products }), "/products/", json(POST, { name: 1 }));

			expect(response.status).toBe(UnprocessableContent);
			expect(await response.json()).toBeDefined();

		});

	});

	describe("shapes", () => {

		it("rejects shapes holding no collection of resources", async () => {

			expect(() => create({ shape: Product })).toThrow(TypeError);

		});

		it("rejects shapes holding several collections of resources", async () => {

			const Catalog = resource({ products: multiple(reference(Product)), more: multiple(reference(Product)) });

			expect(() => create({ shape: Catalog })).toThrow(TypeError);

		});

	});

	it("reports refused creations", async () => {

		const { response } = await serve(create({ shape: Products }), "/products/", json(POST, { name: "widget" }));

		expect(response.status).toBe(Conflict);

	});

});

describe("slug()", () => {

	it("converts text to lowercase hyphenated slugs", async () => {

		expect(slug("  Héllo,   Wörld! ")).toBe("hello-world");

	});

	it("url-decodes text", async () => {

		expect(slug("caf%C3%A9%20bar")).toBe("cafe-bar");

	});

	it("returns undefined where no letter or digit is left", async () => {

		expect(slug(" -!? ")).toBeUndefined();

	});

});

describe("update()", () => {

	it("replaces resources named by the request target", async () => {

		const mock = acknowledging();

		const { origin, response } = await serve(
			mounted(update({ shape: Product }), stub({ update: mock })),
			"/products/1",
			json(PUT, { id: "/products/1", name: "widget" })
		);

		expect(response.status).toBe(NoContent);

		expect(mock.mock.calls[0]?.[0]).toEqual({
			entry: `${origin}/products/1`,
			shape: Product,
			state: { id: `${origin}/products/1`, name: "widget" }
		});

	});

	it("reports bodies naming another resource", async () => {

		const mock = acknowledging();

		const { response } = await serve(
			mounted(update({ shape: Product }), stub({ update: mock })),
			"/products/1",
			json(PUT, { id: "/products/2", name: "widget" })
		);

		expect(response.status).toBe(UnprocessableContent);
		expect(mock).not.toHaveBeenCalled();

	});

	it("quotes mismatched identifiers as JSON", async () => {

		const { response } = await serve(
			mounted(update({
				shape: Product,
				decode: state => isObject(state) ? { ...state, id: { x: 1 } } : state
			}), stub({ update: acknowledging() })),
			"/products/1",
			json(PUT, { name: "widget" })
		);

		expect(await response.json()).toBe(`mismatched resource identifier <{"x":1}>`);

	});

	it("resolves request paths against the base", async () => {

		const mock = acknowledging();

		await serve(
			mounted(update({ shape: Product }), stub({ update: mock }), base),
			"/products/1",
			json(PUT, { name: "widget" })
		);

		expect(mock.mock.calls[0]?.[0]).toMatchObject({
			entry: "https://data.example.com/products/1",
			state: { id: "https://data.example.com/products/1" }
		});

	});

	describe("bodies", () => {

		it("resolves body IRIs against the base before decoding", async () => {

			const mock = acknowledging();
			const decode = vi.fn((state: unknown) => state);

			await serve(
				mounted(update({ shape: Products, decode }), stub({ update: mock }), base),
				"/products/",
				json(PUT, { members: ["/products/1"] })
			);

			expect(decode.mock.calls[0]?.[0]).toEqual({ members: ["https://data.example.com/products/1"] });

			expect(mock.mock.calls[0]?.[0]).toMatchObject({
				state: { members: ["https://data.example.com/products/1"] }
			});

		});

		it("resolves body IRIs against the request origin where no base is given", async () => {

			const mock = acknowledging();

			const { origin } = await serve(
				mounted(update({ shape: Products }), stub({ update: mock })),
				"/products/",
				json(PUT, { members: ["/products/1"] })
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ state: { members: [`${origin}/products/1`] } });

		});

		it("decodes bodies before validation", async () => {

			const mock = acknowledging();

			await serve(
				mounted(update({
					shape: Product,
					decode: state => isObject(state) ? { ...state, name: "default" } : state
				}), stub({ update: mock })),
				"/products/1",
				json(PUT, {})
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ state: { name: "default" } });

		});

		it("reports bodies not stated as JSON, accepting JSON", async () => {

			const { response } = await serve(update({ shape: Product }), "/products/1", {
				method: PUT,
				headers: { "Content-Type": "text/plain" },
				body: "widget"
			});

			expect(response.status).toBe(UnsupportedMediaType);
			expect(response.headers.get("Accept")).toBe("application/json");

		});

		it("reports invalid bodies", async () => {

			const { response } = await serve(update({ shape: Product }), "/products/1", json(PUT, { name: 1 }));

			expect(response.status).toBe(UnprocessableContent);

		});

	});

	describe("store rejections", () => {

		it("reports trace rejections with the violation trace", async () => {

			const { response } = await serve(
				mounted(
					update({ shape: Product }),
					stub({ update: rejecting(new TraceError("rejected", ["conflicting state"])) })
				),
				"/products/1",
				json(PUT, { name: "widget" })
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(await response.json()).toEqual(["conflicting state"]);

		});

		it("reports range rejections with their message", async () => {

			const { response } = await serve(
				mounted(update({ shape: Product }), stub({ update: rejecting(new RangeError("conflicting state")) })),
				"/products/1",
				json(PUT, { name: "widget" })
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(await response.json()).toEqual("conflicting state");

		});

	});

	it("reports missing resources", async () => {

		const { response } = await serve(update({ shape: Product }), "/products/1", json(PUT, { name: "widget" }));

		expect(response.status).toBe(NotFound);

	});

});

describe("mutate()", () => {

	it("changes resources named by the request target", async () => {

		const mock = acknowledging();

		const { origin, response } = await serve(
			mounted(mutate({ shape: Product }), stub({ mutate: mock })),
			"/products/1",
			json(PATCH, { name: "widget" })
		);

		expect(response.status).toBe(NoContent);

		expect(mock.mock.calls[0]?.[0]).toEqual({
			entry: `${origin}/products/1`,
			shape: Product,
			state: { id: `${origin}/products/1`, name: "widget" }
		});

	});

	it("reports bodies naming another resource", async () => {

		const mock = acknowledging();

		const { response } = await serve(
			mounted(mutate({ shape: Product }), stub({ mutate: mock })),
			"/products/1",
			json(PATCH, { id: "/products/2" })
		);

		expect(response.status).toBe(UnprocessableContent);
		expect(mock).not.toHaveBeenCalled();

	});

	it("resolves request paths against the base", async () => {

		const mock = acknowledging();

		await serve(
			mounted(mutate({ shape: Product }), stub({ mutate: mock }), base),
			"/products/1",
			json(PATCH, { price: 10 })
		);

		expect(mock.mock.calls[0]?.[0]).toMatchObject({
			entry: "https://data.example.com/products/1",
			state: { id: "https://data.example.com/products/1", price: 10 }
		});

	});

	describe("bodies", () => {

		it("keeps members set to null", async () => {

			const mock = acknowledging();

			const { origin } = await serve(
				mounted(mutate({ shape: Product }), stub({ mutate: mock })),
				"/products/1",
				json(PATCH, { price: null })
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ state: { id: `${origin}/products/1`, price: null } });

		});

		it("resolves body IRIs against the base before decoding", async () => {

			const mock = acknowledging();
			const decode = vi.fn((state: unknown) => state);

			await serve(
				mounted(mutate({ shape: Products, decode }), stub({ mutate: mock }), base),
				"/products/",
				json(PATCH, { members: ["/products/1"] })
			);

			expect(decode.mock.calls[0]?.[0]).toEqual({ members: ["https://data.example.com/products/1"] });

			expect(mock.mock.calls[0]?.[0]).toMatchObject({
				state: { members: ["https://data.example.com/products/1"] }
			});

		});

		it("decodes bodies before validation", async () => {

			const mock = acknowledging();

			await serve(
				mounted(mutate({
					shape: Product,
					decode: state => isObject(state) ? { ...state, name: "stamped" } : state
				}), stub({ mutate: mock })),
				"/products/1",
				json(PATCH, { price: 10 })
			);

			expect(mock.mock.calls[0]?.[0]).toMatchObject({ state: { name: "stamped", price: 10 } });

		});

		it("reports bodies not stated as JSON with the accepted patch format", async () => {

			const { response } = await serve(mutate({ shape: Product }), "/products/1", {
				method: PATCH,
				headers: { "Content-Type": "text/plain" },
				body: "widget"
			});

			expect(response.status).toBe(UnsupportedMediaType);
			expect(response.headers.get("Accept-Patch")).toBe("application/json");

		});

		it("reports malformed bodies", async () => {

			const { response } = await serve(mutate({ shape: Product }), "/products/1", json(PATCH, "{"));

			expect(response.status).toBe(BadRequest);

		});

		it.each<[string, unknown]>([
			["invalid members", { name: 1 }],
			["undeclared members", { color: "red" }],
			["deleted required members", { name: null }]
		])("reports %s", async (_, body) => {

			const mock = acknowledging();

			const { response } = await serve(
				mounted(mutate({ shape: Product }), stub({ mutate: mock })),
				"/products/1",
				json(PATCH, body)
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(mock).not.toHaveBeenCalled();

		});

	});

	describe("store rejections", () => {

		it("reports trace rejections with the violation trace", async () => {

			const { response } = await serve(
				mounted(
					mutate({ shape: Product }),
					stub({ mutate: rejecting(new TraceError("rejected", ["conflicting state"])) })
				),
				"/products/1",
				json(PATCH, { name: "widget" })
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(await response.json()).toEqual(["conflicting state"]);

		});

		it("reports range rejections with their message", async () => {

			const { response } = await serve(
				mounted(mutate({ shape: Product }), stub({ mutate: rejecting(new RangeError("conflicting state")) })),
				"/products/1",
				json(PATCH, { name: "widget" })
			);

			expect(response.status).toBe(UnprocessableContent);
			expect(await response.json()).toEqual("conflicting state");

		});

	});

	it("reports missing resources", async () => {

		const { response } = await serve(mutate({ shape: Product }), "/products/1", json(PATCH, { name: "widget" }));

		expect(response.status).toBe(NotFound);

	});

});

describe("deleet()", () => {

	it("removes resources named by the request target", async () => {

		const mock = acknowledging();

		const { origin, response } = await serve(
			mounted(deleet({ shape: Product }), stub({ delete: mock })),
			"/products/1",
			{ method: DELETE }
		);

		expect(response.status).toBe(NoContent);
		expect(mock.mock.calls[0]?.[0]).toEqual({ entry: `${origin}/products/1`, shape: Product });

	});

	it("resolves request paths against the base", async () => {

		const mock = acknowledging();

		await serve(
			mounted(deleet({ shape: Product }), stub({ delete: mock }), base),
			"/products/1",
			{ method: DELETE }
		);

		expect(mock.mock.calls[0]?.[0]).toMatchObject({ entry: "https://data.example.com/products/1" });

	});

	it("reports missing resources", async () => {

		const { response } = await serve(deleet({ shape: Product }), "/products/1", { method: DELETE });

		expect(response.status).toBe(NotFound);

	});

	it("passes on store failures to the error middleware", async () => {

		const { response } = await serve(
			mounted(deleet({ shape: Product }), stub({ delete: rejecting(new Error("unavailable")) })),
			"/products/1",
			{ method: DELETE }
		);

		expect(response.status).toBe(InternalServerError);

	});

});
