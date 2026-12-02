import type { components, operations } from "@/lib/api/schema";

/*
 * Helpers for reading the generated schema: a component by name and the success answer of an operation. Admin modules
 * derive their types from these instead of copying an API shape by hand.
 */

export type Schemas = components["schemas"];

type Content<R> = R extends { content: { "application/json": infer B } } ? B : never;

/** The JSON body of an operation's 200, 201 or 202 answer. */
export type Ok<K extends keyof operations> = operations[K]["responses"] extends infer R
  ? R extends { 200: infer A }
    ? Content<A>
    : R extends { 201: infer A }
      ? Content<A>
      : R extends { 202: infer A }
        ? Content<A>
        : never
  : never;
