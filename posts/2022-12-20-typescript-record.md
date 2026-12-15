---
layout: post
title: "TypeScript Record Type: Practical Examples, Lookup Safety, and Trade-Offs"
date: 2022-12-20T22:47:55.000+11:00
lastModified: 2026-12-15T11:30:00.000+11:00
comments: true
tags:
- Typescript
- Node.js
- Javascript
- Web Development
cover: "/images/typescript-record/01typescript-record.jpg"
pagetitle: "TypeScript Record Type: Practical Examples, Lookup Safety, and Trade-Offs"
description: "Learn how to use TypeScript Record<K, V> in production: union-key enforcement, safe key lookups with noUncheckedIndexedAccess and Partial, Record vs index signatures vs Map, and typed Object.entries iteration."
keywords: typescript record, record typescript, typescript record type, typescript record get value by key, typescript record example
---
The TypeScript `Record<K, V>` utility type lets you define a strongly typed key-value object without falling back to `any`. When used with union keys, it guarantees at compile time that every expected key is present and every value matches the right shape. In this guide, you will learn how `Record<K, V>` works in real TypeScript codebases, how to read values safely by key, when to choose `Record` over index signatures or `Map`, and how to iterate over records without losing key types. Let's get going!

<!-- more -->

<img class="center" loading="lazy" src="/images/typescript-record/01typescript-record.jpg" title="TypeScript Record Type: Practical Examples, Lookup Safety, and Trade-Offs" alt="TypeScript Record Type illustrated with a music Record player">

## Table of contents

- [Syntax and union-key enforcement](#syntax-and-union-key-enforcement)
  - [Basic Record example](#basic-record-example)
  - [Enforcing union keys with a Quotes lookup table](#enforcing-union-keys-with-a-quotes-lookup-table)
- [Reading values safely by key](#reading-values-safely-by-key)
  - [The hidden undefined bug with string keys](#the-hidden-undefined-bug-with-string-keys)
  - [Enable noUncheckedIndexedAccess](#enable-nouncheckedindexedaccess)
  - [Use Partial with Record for sparse maps](#use-partial-with-record-for-sparse-maps)
- [Record vs index signatures vs Map](#record-vs-index-signatures-vs-map)
- [Iterating over a Record cleanly](#iterating-over-a-record-cleanly)
- [TypeScript Record in JavaScript](#typescript-record-in-javascript)
- [Conclusion](#conclusion)

## Syntax and union-key enforcement

TypeScript ships with globally available [utility types](https://www.typescriptlang.org/docs/handbook/utility-types.html) for common type transformations. Under the hood, `Record` is a single mapped type:

```ts
type Record<K extends keyof any, T> = {
  [P in K]: T;
};
```

Here, `keyof any` resolves to `string | number | symbol` (the valid JavaScript object key types, also aliased as `PropertyKey`), and `T` is the value type for every key in `K`.

In practice, `Record<K, V>` does two different jobs depending on what you pass as `K`:

1. **Broad key type** (`Record<string, V>` or `Record<number, V>`): Acts as an open dictionary where any string or number key is allowed and all values share type `V`.
2. **Finite union or enum key type** (`Record<'a' | 'b', V>`): Acts as an exhaustive map where the TypeScript compiler requires every key in the union to exist and rejects any unknown or duplicate key.

### Basic Record example

Here is a minimal example (`src/simple-record.ts`) using `Record<number, string>`:

```ts
const record: Record<number, string> = {
  1: 'first',
  2: 'second',
  // 1: 'duplicate key is a compile error'
  // a: 'string key is not allowed when K is number'
};

console.log(`first in the record: ${record[1]}`);
```

If you repeat key `1`, the compiler fails with `An object literal cannot have multiple properties with the same name`. If you add a string key like `a`, TypeScript rejects it because `K` is `number`.

Running the file with Node.js (or `npx ts-node src/simple-record.ts`) outputs:

```bash
first in the record: first
```

### Enforcing union keys with a Quotes lookup table

Where `Record<K, V>` pays off most in production is pairing it with a [union type](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#union-types) or a [TypeScript enum](/blog/2024/01/typescript-enum/). Suppose you load quotes (similar to the database table in the [Node.js PostgreSQL tutorial](/blog/2021/01/nodejs-postgresql-tutorial/)) or maintain a fixed set of IDs or statuses that must all be mapped:

```ts
type Quote = {
  quote: string;
  author: string;
};

type QuoteId = 1 | 2 | 3 | 4 | 5;

type QuotesList = Record<QuoteId, Quote>;

const quotes: QuotesList = {
  1: {
    quote: 'There are only two kinds of languages: the ones people complain about and the ones nobody uses.',
    author: 'Bjarne Stroustrup',
  },
  2: {
    quote: 'Any fool can write code that a computer can understand. Good programmers write code that humans can understand.',
    author: 'Martin Fowler',
  },
  3: {
    quote: 'First, solve the problem. Then, write the code.',
    author: 'John Johnson',
  },
  4: {
    quote: 'Java is to JavaScript what car is to Carpet.',
    author: 'Chris Heilmann',
  },
  5: {
    quote: 'Always code as if the guy who ends up maintaining your code will be a violent psychopath who knows where you live.',
    author: 'John Woods',
  },
  // 5: { // error ts(1117): An object literal cannot have multiple properties with the same name.
  //   quote: 'Truth can only be found in one place: the code.',
  //   author: 'Robert C. Martin',
  // },
  // 6: { // error ts(2322): Object literal may only specify known properties, and '6' does not exist in type 'QuotesList'.
  //   quote: 'SQL, Lisp, and Haskell are the only programming languages that I’ve seen where one spends more time thinking than typing.',
  //   author: 'Philip Greenspun',
  // },
};

console.log('quote 3:', quotes[3]);
```

Because `QuoteId` is the union `1 | 2 | 3 | 4 | 5`, TypeScript enforces exhaustiveness:

- Omitting key `4` causes a compile error (`Property '4' is missing in type ...`).
- Adding key `6` causes an excess property error (`ts(2322)`).
- Looking up `quotes[3]` is an `O(1)` hash-table property lookup and is guaranteed to return a `Quote`.

This same pattern shines for mapping domain states, such as HTTP status labels, role permissions, or billing plan limits:

```ts
type Plan = 'free' | 'pro' | 'enterprise';

const rateLimitPerMinute: Record<Plan, number> = {
  free: 60,
  pro: 600,
  enterprise: 5000,
};
```

If someone later adds `'team'` to the `Plan` union, every `Record<Plan, ...>` lookup table in your codebase immediately surfaces a compile error until `'team'` is handled.

You can run the full Quotes example from this [GitHub repository](https://github.com/geshan/typescript-record) (see [`src/typescript-record.ts`](https://github.com/geshan/typescript-record/blob/master/src/typescript-record.ts)):

```bash
npx ts-node src/typescript-record.ts
```

It prints:

```bash
quotes:  {
  quote: 'First, solve the problem. Then, write the code.',
  author: 'John Johnson'
}
```

## Reading values safely by key

A common question is how to get a value by key from a TypeScript `Record` without risking runtime crashes. The safety depends entirely on whether `K` is a closed union or an open `string`/`number` type.

### The hidden undefined bug with string keys

When `K` is `string` (or `number`), TypeScript's default compiler settings assume every possible string key exists in the object:

```ts
type User = {
  id: string;
  email: string;
};

const usersById: Record<string, User> = {
  u1: { id: 'u1', email: 'alice@example.com' },
};

// Default tsconfig: TypeScript infers `user` as `User`, NOT `User | undefined`!
const user = usersById['does-not-exist'];

// Compiles cleanly, then throws TypeError at runtime:
// Cannot read properties of undefined (reading 'email')
console.log(user.email);
```

This is one of the most frequent sources of `undefined` crashes in TypeScript codebases. Even though `usersById` only has one entry, indexing with an arbitrary string tells the compiler to return `User`.

### Enable noUncheckedIndexedAccess

The cleanest project-wide fix is enabling `noUncheckedIndexedAccess` in `tsconfig.json`:

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true
  }
}
```

With `noUncheckedIndexedAccess` turned on, reading any dynamic key from `Record<string, User>` returns `User | undefined`. TypeScript now forces you to handle the missing-key case before touching properties:

```ts
function getUserEmail(users: Record<string, User>, id: string): string {
  const user = users[id];
  if (!user) {
    return 'unknown@example.com';
  }

  return user.email;
}
```

Notice that finite union records are unaffected by this flag when you index with a member of the union. For `rateLimitPerMinute: Record<Plan, number>`, `rateLimitPerMinute['pro']` still has type `number` because the compiler already proved `'pro'` is present.

### Use Partial with Record for sparse maps

Sometimes you have a known union of keys, like feature flags or locale overrides, where only a subset of keys will be populated at runtime. In that case, wrap `Record` in `Partial`:

```ts
type FeatureFlag = 'darkMode' | 'betaSearch' | 'newCheckout';

const tenantOverrides: Partial<Record<FeatureFlag, boolean>> = {
  darkMode: true,
};

function isFlagEnabled(
  overrides: Partial<Record<FeatureFlag, boolean>>,
  flag: FeatureFlag,
  fallback = false
): boolean {
  return overrides[flag] ?? fallback;
}

console.log(isFlagEnabled(tenantOverrides, 'darkMode'));    // true
console.log(isFlagEnabled(tenantOverrides, 'betaSearch'));  // false
```

`Partial<Record<FeatureFlag, boolean>>` gives you both benefits at once:

- Only valid `FeatureFlag` keys are allowed (typos fail at compile time).
- Every key lookup returns `boolean | undefined`, so callers must handle missing keys (using nullish coalescing `??` or an explicit guard), even if `noUncheckedIndexedAccess` is disabled.

When keys come from external input (such as query strings or parsed JSON), avoid the `in` operator for membership checks because `'toString' in obj` evaluates to `true` via `Object.prototype`. Use `Object.hasOwn(obj, key)` instead:

```ts
function getSafeUser(users: Record<string, User>, id: string): User | undefined {
  if (!Object.hasOwn(users, id)) {
    return undefined;
  }

  return users[id];
}
```

If your lookup function also accepts optional fallback arguments, see [TypeScript optional parameters](/blog/2022/06/typescript-optional-parameters/) for clean parameter typing.

## Record vs index signatures vs Map

Engineers often ask whether to reach for `Record<K, V>`, an index signature `{ [key: string]: V }`, or JavaScript's built-in `Map<K, V>`. Each solves a slightly different problem:

| Aspect | `Record<K, V>` | Index signature `{ [id: string]: V }` | `Map<K, V>` |
| :--- | :--- | :--- | :--- |
| Key types allowed | `string`, `number`, `symbol`, or literal unions / enums | `string`, `number`, `symbol`, or template literal strings (not finite unions directly) | Any type (strings, numbers, objects, functions) |
| Exhaustive union checks | Yes | No | No |
| Missing-key return type | `V` by default (`V \| undefined` with `noUncheckedIndexedAccess` or `Partial`) | `V` by default (`V \| undefined` with `noUncheckedIndexedAccess`) | Always `V \| undefined` via `.get(key)` |
| Prototype key collisions (`__proto__`, `constructor`) | Possible unless created with `Object.create(null)` | Possible unless created with `Object.create(null)` | Immune |
| JSON serialization | Direct (`JSON.stringify`) | Direct (`JSON.stringify`) | Requires conversion (`Object.fromEntries(map)`) |
| Frequent dynamic add/delete and `.size` | Plain object overhead; `Object.keys(obj).length` | Plain object overhead; `Object.keys(obj).length` | Built-in `.size`, `.delete()`, and guaranteed insertion order |

**Quick rules of thumb:**

- **Use `Record<K, V>`** when keys come from a fixed union or enum (for compile-time exhaustiveness), or as concise shorthand for `Record<string, V>` in DTOs and JSON payloads.
- **Use an index signature** when you want a self-documenting key name (such as `{ [userId: string]: User }`), when you need known named properties alongside dynamic keys, or for recursive object types where `Record` triggers a circular reference error:

```ts
// Index signature documents the key meaning and supports recursion
type JsonObject = {
  [property: string]: string | number | boolean | null | JsonObject | JsonObject[];
};
```

- **Use `Map<K, V>`** for runtime caches, counters, or lookups built from untrusted user keys. `.get(key)` always returns `V | undefined`, keys never collide with `Object.prototype`, and `.size` is `O(1)`.

## Iterating over a Record cleanly

Iterating over a union-keyed `Record` is a classic TypeScript friction point. Look at what happens when you call `Object.entries()` on a `Record<Plan, number>`:

```ts
type Plan = 'free' | 'pro' | 'enterprise';

const rateLimitPerMinute: Record<Plan, number> = {
  free: 60,
  pro: 600,
  enterprise: 5000,
};

// Inferred type: [string, number][] (NOT [Plan, number][])
const entries = Object.entries(rateLimitPerMinute);
```

TypeScript widens the keys to `string` intentionally. Because TypeScript uses structural typing, a function accepting `Record<Plan, number>` could legally receive an object with extra properties at runtime, so `Object.keys` and `Object.entries` refuse to promise that only `Plan` keys exist.

Here are the three cleanest ways to iterate depending on what you need:

1. **If you only need values**, use `Object.values(rateLimitPerMinute)`. TypeScript preserves the value type (`number[]`) without any cast.
2. **If your keys are already `string`** (`Record<string, User>`), `Object.entries(users)` gives `[string, User][]`, which is already exact.
3. **If you control the union-keyed object and need typed `[K, V]` pairs**, isolate the assertion in a small reusable helper instead of scattering `as Plan` [type casts](/blog/2023/08/typescript-cast/) across your codebase:

```ts
function typedEntries<K extends PropertyKey, V>(
  record: Record<K, V>
): [K, V][] {
  return Object.entries(record) as [K, V][];
}

for (const [plan, limit] of typedEntries(rateLimitPerMinute)) {
  // `plan` is inferred as `Plan`, `limit` is inferred as `number`
  console.log(`${plan}: ${limit} req/min`);
}
```

Use `typedEntries` only on records you created and own (such as config maps or static lookup tables). For untrusted JSON coming over the network, keep the `string` key type from `Object.entries` and validate keys at runtime.

If the record is a `Partial<Record<K, V>>`, type the helper parameter as `Partial<Record<K, V>>` and return `[K, V | undefined][]` (or filter out `undefined` values before returning `[K, V][]`).

## TypeScript Record in JavaScript

JavaScript itself does not have a native `Record` type. `Record<K, V>` exists only in TypeScript's type system to check your code at compile time, and the compiler strips it away when emitting JavaScript.

When you compile the Quotes example with `npx tsc`, the emitted JavaScript is just a plain object literal:

```js
"use strict";
const quotes = {
  1: {
    quote: 'There are only two kinds of languages: the ones people complain about and the ones nobody uses.',
    author: 'Bjarne Stroustrup',
  },
  2: {
    quote: 'Any fool can write code that a computer can understand. Good programmers write code that humans can understand.',
    author: 'Martin Fowler',
  },
  3: {
    quote: 'First, solve the problem. Then, write the code.',
    author: 'John Johnson',
  },
  4: {
    quote: 'Java is to JavaScript what car is to Carpet.',
    author: 'Chris Heilmann',
  },
  5: {
    quote: 'Always code as if the guy who ends up maintaining your code will be a violent psychopath who knows where you live.',
    author: 'John Woods',
  },
};

console.log('quote 3:', quotes[3]);
```

Because `Record<K, V>` disappears at runtime, it adds zero runtime overhead, and it also provides zero runtime validation. If data crosses a network boundary (for example, an API response fetched with [Axios and TypeScript](/blog/2023/11/axios-typescript/)), validate it at runtime before trusting it as a `Record`.

## Conclusion

The TypeScript `Record<K, V>` utility type is more than a shorthand for key-value objects. Paired with literal unions or enums, it gives you compile-time exhaustiveness checks that catch missing cases before code ships.

To use `Record` safely in production:

- Prefer finite union keys (`Record<Plan, number>`) when the key set is known ahead of time.
- Turn on `noUncheckedIndexedAccess` (or use `Partial<Record<K, V>>`) so missing-key lookups cannot slip past the compiler as `undefined`.
- Reach for `Map<K, V>` instead of `Record<string, V>` when keys are dynamic, untrusted, or non-string.
- Keep `Object.entries` assertions localized in a small helper for records you own, and remember that `Record` compiles to a plain JavaScript object with no runtime checks.

Keep coding!
