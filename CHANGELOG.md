# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> [!NOTE]
> Published as `@grafctory/gate` from version 0.14.1; earlier versions were published as `@metreeca/gate`.

## [Unreleased](https://github.com/grafctory/gate/compare/v0.19.0...HEAD)

### Changed

- Every package declares npm 11.5.1 or later in `engines`, next to Node.js 22.22.0, matching the npm release the
  packages are built and published with

## [0.19.0](https://github.com/grafctory/gate/compare/v0.18.0...v0.19.0) - 2026-12-17

### Added

- Drivers serve `PATCH` through `mutate()` ([#4](https://github.com/grafctory/gate/issues/4)), so clients may
  change some members of a resource and keep the others as stored. A member set to `null` is deleted, and `OPTIONS`
  responses name `application/json` as the accepted patch format, so clients may discover it before sending one

### Changed

- **Breaking**: Upgrade `@grafctory/core` to `^0.16.0`, `@grafctory/blue` to `^0.18.0`, `@grafctory/http` to `^0.10.0`,
  `@grafctory/keep` to `^0.18.0`, `@grafctory/qest` to `^0.17.0` and `@grafctory/tape` to `^0.15.0`; projects using
  Core, Blue, HTTP, Keep, QEST or Tape alongside this package raise their own dependencies to match, so that every
  package shares a single copy of each. Validation failures in `422` responses carry the messages as Blue now words
  them, so clients matching on their text update the strings they expect
- **Breaking**: Drivers reject a `POST` body stating an identifier with `422 Unprocessable Content`
  ([#12](https://github.com/grafctory/gate/issues/12)), so a client can no longer place a new resource outside the
  container it posts to. The container names every new resource, and clients suggest a readable name through the
  `Slug` header instead

## [0.18.0](https://github.com/grafctory/gate/compare/v0.17.0...v0.18.0) - 2026-12-04

### Added

- Servers started with a `base` keep search engines on its host. Responses served under any other host carry an
  `X-Robots-Tag: noindex` header, so preview deployments and platform addresses stay out of search results

### Changed

- **Breaking**: Upgrade `@grafctory/core` to `^0.15.0`, `@grafctory/blue` to `^0.17.0`, `@grafctory/http` to `^0.9.0`,
  `@grafctory/keep` to `^0.17.0`, `@grafctory/qest` to `^0.16.0` and `@grafctory/tape` to `^0.14.0`; projects using
  Core, Blue, HTTP, Keep, QEST or Tape alongside this package raise their own dependencies to the same ranges as well,
  so that every package in the project shares a single copy of each upgraded package
- **Breaking**: `server()` is closed by default. A server created without a scope admits only bare retrieval and refuses
  nested and collection templates with `422`. Route templates are held to the same scope as client templates. The scope
  takes `stats` in place of `plain`, and admits aggregates only when `stats` is `true`. An omitted or zero `depth` or
  `limit` closes nesting or collections rather than leaving them unbounded. Pass an explicit scope to widen it, with
  `Infinity` lifting the bound on nesting or on pages altogether for trusted callers
- **Breaking**: `@grafctory/gate/driver` `driver()` validates request bodies with the Blue 0.17 rules for localised
  text; shapes pass the content shape to `dictionary()` as its first argument, with `minLength` and `maxLength` moved
  there, and validation reports name length violations of localised text by the `{length}` facet, where they used to
  name the `{minLength}` or `{maxLength}` facets of the dictionary shape

## [0.17.0](https://github.com/grafctory/gate/compare/v0.16.0...v0.17.0) - 2026-12-03

### Changed

- **Breaking**: Upgrade `@grafctory/http` to `^0.8.0` and `@grafctory/keep` to `^0.16.0`; projects using them
  alongside this package raise their own ranges as well, so that each is shared as a single copy

## [0.16.0](https://github.com/grafctory/gate/compare/v0.15.1...v0.16.0) - 2026-12-02

### Changed

- **Breaking**: `@grafctory/gate/worker`: `worker()` passes the request that triggered it to the action, which can read
  the parameters of the call to qualify the run. Actions taking no argument keep working unchanged. Wrap an action
  passed by reference with optional parameters of its own, as in `worker(async () => sync())`, since it would
  otherwise receive the request in their place

## [0.15.1](https://github.com/grafctory/gate/compare/v0.15.0...v0.15.1) - 2026-11-27

### Changed

- README guides usage through task-oriented sections, with each security warning placed beside the feature it guards

## [0.15.0](https://github.com/grafctory/gate/compare/v0.14.1...v0.15.0) - 2026-11-26

### Changed

- **Breaking**: Upgrade `@grafctory/blue` to `^0.16.0` and `@grafctory/keep` to `^0.15.0`; projects using them
  alongside this package raise their own ranges to match, so that each of them is shared as a single copy. Required
  localised members stated as `{}` or `{ en: [] }` now fail validation: submit text under at least one language tag,
  or declare the member `optional()` in the shape where an empty value is legitimate
- README introduces the package as part of the Grafctory framework, and bug reports by email go to `info@grafctory.dev`

### Fixed

- Negotiate `Accept-Language` as `@grafctory/qest` prescribes, so that clients accepting any language get content in
  the languages the server `locale` lists by priority, and language-neutral values are always served as a last resort
  ([#10](https://github.com/grafctory/gate/issues/10))

## [0.14.1](https://github.com/grafctory/gate/compare/v0.14.0...v0.14.1) - 2026-11-24

### Changed

- Maintenance release with no change to the published API or behaviour

## [0.14.0](https://github.com/grafctory/gate/compare/v0.13.0...v0.14.0) - 2026-11-19

### Changed

- **Breaking**: Upgrade `@metreeca/blue` and `@metreeca/qest` to `^0.15.0` and `@metreeca/keep` to `^0.14.0`; projects
  using them alongside this package raise their own ranges to match, so that each of them is shared as a single copy

## [0.13.0](https://github.com/grafctory/gate/compare/v0.12.0...v0.13.0) - 2026-11-17

### Added

- Let `server()` take a `@metreeca/keep` scope bounding the page size, nesting and aggregates client templates may ask
  for on every driver at once; its `locale` serves requests whose `Accept-Language` header names no language
- Let `driver()` take a `virtual` option serving a resource derived from the store rather than held in it, such as a
  listing of every instance of a class; virtual drivers support `lookup()` only and reject writes with a `TypeError`

### Changed

- **Breaking**: Upgrade `@metreeca/blue`, `@metreeca/core` and `@metreeca/qest` to `^0.14.0`, `@metreeca/keep` and
  `@metreeca/tape` to `^0.13.0` and `@metreeca/http` to `^0.6.0`; projects using them alongside this package raise
  their own ranges to the same versions, so that each of them is shared as a single copy
- Let client templates retrieve hidden members by naming them: `hidden` is presentational and only leaves a member out
  of the default view served to a request carrying no query component, whatever the server template states
- **Breaking**: Reject with `422 Unprocessable Content` client templates naming undeclared members, stating malformed
  entries or entries conflicting with the server template, which were silently dropped or replaced by the server
  entry; clients drop or correct the offending entries, which no longer fall back to the server template
- **Breaking**: Serve client `#` page sizes as stated, rather than capped by the server template; applications relying
  on the server template to cap them set `server(store, { limit })`, which rejects oversized requests instead
- **Breaking**: Reject with `422 Unprocessable Content` `PUT` bodies naming a resource other than the request target,
  and `POST` bodies stating an identifier that is not a string, rather than silently replacing the identifier they
  state; clients omit the identifier, or state the request target in `PUT` bodies and a string in `POST` bodies

### Removed

- **Breaking**: Remove the `LookupHooks` and `WriteHooks` types and the `scope` retrieval hook: bound retrieval once
  for the whole application with `server(store, scope)`, which every route enforces, and derive the hook types where
  needed as `Parameters<Driver["lookup"]>[0]` and `Parameters<Driver["create"]>[0]`

### Fixed

- Mark `Driver.lookup()` responses as varying by `Accept-Language`, so that HTTP caches no longer serve content
  localised for one language to requests asking for another

## [0.12.0](https://github.com/grafctory/gate/compare/v0.11.0...v0.12.0) - 2026-10-22

### Added

- Add `@metreeca/gate/driver`: `driver()` serves the resources a `@metreeca/blue` shape describes as a REST/JSON API,
  enabling retrieval, creation, replacement and removal per route, with no handler code to write
- Let `server()` take the `@metreeca/keep` store holding the resources served by every driver of the application
- Add `ServerOpts.base`, the canonical IRI identifying served resources wherever the server runs; IRIs sharing its
  scheme and authority are exchanged with clients in root-relative form, in payloads and `Location` headers alike

### Changed

- Declare `express` as a peer dependency and `@types/express` as an optional one: applications now install `express`
  themselves, choosing the Express release their own routes build on alongside the package
- Depend on `@metreeca/blue` `^0.13.1`, `@metreeca/keep` `^0.12.2` and `@metreeca/qest` `^0.13.0`, imported by drivers

### Security

- Upgrade `vite` to `8.3.5`, `vitest` to `4.1.12` and `markdown-it` to `14.3.3`, clearing the advisories `npm audit`
  raised against them (development dependencies only, so applications installing the package are unaffected)

## [0.11.0](https://github.com/grafctory/gate/compare/v0.10.0...v0.11.0) - 2026-10-19

### Added

- `Server` and `ServerOpts`: the type of the applications created by `server()`, and the options of their `listen()`
- `ServerOpts.signal`: closes the server on demand when aborted, as `SIGINT` or `SIGTERM` would
- `@metreeca/gate/client`: `client()` serves a browser client from the same origin as the API; client-side addresses
  survive reloads, and HTTP caches keep pages apart from API responses for the same address
- `@metreeca/gate/worker`: `worker()` runs an asynchronous action on each request, answering `200 OK` once it
  completes and passing its failures on to the error middleware of the surrounding stack

### Changed

- `server()` creates an Express application served over HTTP by its own `listen()`, replacing `server.start()` and
  `server.stop()`; `listen()` returns a promise that settles once the server is closed by its signal or by the process
- `ServerOpts.host` rejects addresses containing whitespace as malformed
- `ServerOpts.port` defaults to a free port assigned by the operating system instead of `8080`
- `ServerOpts.proxies` defaults to `0` instead of `1`, trusting no forwarded caller address unless proxies are declared
- `shutdown` option renamed to `ServerOpts.grace`, and also applied when the server is closed through its signal
- Upgrade `@metreeca/core` to `^0.13.0`
- Upgrade `@metreeca/http` to `^0.5.0`
- Upgrade `@metreeca/tape` to `^0.12.0`

### Removed

- Dependencies on `@metreeca/blue`, `@metreeca/keep` and `@metreeca/qest`, which no module of the package imports

## [0.10.0](https://github.com/grafctory/gate/compare/v0.9.1...v0.10.0) - 2026-10-14

### Added

- `server`: HTTP server hosting an Express router behind a proxy, with request tracing, bodiless error responses and
  graceful shutdown on `SIGINT` and `SIGTERM`

### Changed

- Upgrade `@metreeca/blue` to `^0.12.1`
- Upgrade `@metreeca/core` to `^0.12.1`
- Upgrade `@metreeca/http` to `^0.4.1`
- Upgrade `@metreeca/keep` to `^0.11.1`
- Upgrade `@metreeca/qest` to `^0.12.1`
- Upgrade `@metreeca/tape` to `^0.11.1`
- requires `@metreeca/blue` `^0.12.0`, `@metreeca/core` `^0.12.0`, `@metreeca/keep` `^0.11.0` and `@metreeca/qest`
  `^0.12.0`
- requires `@metreeca/http` `^0.4.0`, `@metreeca/tape` `^0.11.0` and `express` `^5.3.0`

## [0.9.1](https://github.com/grafctory/gate/compare/v0.9.0...v0.9.1) - 2026-09-09

### Changed

- requires `@metreeca/blue` `^0.10.0`, `@metreeca/core` `^0.10.0`, `@metreeca/keep` `^0.10.0` and `@metreeca/qest`
  `^0.10.0`, so that the package resolves the storage framework rather than the placeholder `@metreeca/keep` `0.9.0`
  claimed the name with
