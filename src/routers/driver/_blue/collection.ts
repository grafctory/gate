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
 * Collection members.
 *
 * Identifies the collection a resource holds. Requests creating resources in a container and requests filtering its
 * items thus share one definition of that collection, and fail alike where the shape holds none or several of them.
 *
 * @module
 */

import { getShapeProperties, type ResourceShape } from "@grafctory/blue/resource";
import type { Shape } from "@grafctory/blue/value";
import { error, type Identifier, type Lazy } from "@grafctory/core";


/**
 * Identifies the collection a resource holds: its only multi-valued member whose range is admitted.
 *
 * @param shape The shape of the resource, possibly deferred to break definition cycles
 * @param admits Tells whether a multi-valued member ranging over the given shape counts as a collection
 *
 * @returns The name of the only collection `shape` holds
 *
 * @throws {@link !TypeError | TypeError} Where `shape` holds no collection, or several
 */
export function collection(shape: Lazy<ResourceShape>, admits: (range: Lazy<Shape>) => boolean): Identifier {

	const collections = Object.entries(getShapeProperties(shape))
		.filter(([, member]) => member.kind === "property" && member.range.maxCount !== 1 && admits(member.range.shape))
		.map(([name]) => name);

	return collections.length === 1 ? collections[0]
		: collections.length === 0 ? error<Identifier>(new TypeError("missing collection property"))
			: error<Identifier>(new TypeError(`conflicting collection properties [${collections.join(", ")}]`));

}
