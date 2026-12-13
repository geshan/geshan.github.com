---
layout: post
title: "How to query and index JSONB in Postgres with practical examples"
date: 2026-12-14T07:45:00.000+11:00
comments: true
tags:
- Postgres
- Software Engineering
- Web Development
cover: "/images/postgres-jsonb/01postgres-jsonb.jpg"
pagetitle: "Postgres JSONB: How to query, update, and index JSON Data"
description: "Learn how to store, query, filter, update, and index JSONB data in PostgreSQL with practical SQL examples, GIN indexes, and performance tips."
keywords: postgres jsonb, postgresql jsonb query, postgres query jsonb array, postgres jsonb gin index, postgres json vs jsonb
---
Relational databases shine when your data fits neatly into rows and columns, yet real-world applications almost always carry semi-structured data alongside core records. Think of API payloads, webhook events, user preferences, feature flags, or tags. With PostgreSQL's `JSONB` data type, you do not need to spin up a separate NoSQL database just to store and query flexible JSON documents. In this guide, you will learn how `JSONB` works, how to query nested objects and arrays, how to update fields in place, and how to index `JSONB` columns with GIN indexes so lookups stay fast. Let's get started!

<!-- more -->

<img class="center" src="/images/postgres-jsonb/01postgres-jsonb.jpg" title="How to Query and Index JSONB in Postgres with Practical Examples" alt="How to Query and Index JSONB in Postgres with Practical Examples" fetchpriority="high">

## Table of contents

- [JSON vs JSONB in PostgreSQL](#json-vs-jsonb-in-postgresql)
- [Example quote table with JSONB metadata](#example-quote-table-with-jsonb-metadata)
- [Querying JSONB data in Postgres](#querying-jsonb-data-in-postgres)
  - [Extracting fields with arrow operators](#extracting-fields-with-arrow-operators)
  - [Querying nested JSONB objects](#querying-nested-jsonb-objects)
  - [Filtering with containment and key existence operators](#filtering-with-containment-and-key-existence-operators)
  - [Querying JSONB arrays](#querying-jsonb-arrays)
- [Updating JSONB fields in place](#updating-jsonb-fields-in-place)
- [Indexing JSONB with GIN and B-tree indexes](#indexing-jsonb-with-gin-and-b-tree-indexes)
  - [Default GIN index vs jsonb_path_ops](#default-gin-index-vs-jsonb_path_ops)
  - [B-tree expression index for range queries](#b-tree-expression-index-for-range-queries)
- [When to use JSONB and when to avoid it](#when-to-use-jsonb-and-when-to-avoid-it)
- [Conclusion](#conclusion)

## JSON vs JSONB in PostgreSQL

PostgreSQL offers two data types for storing JSON data: `json` and `jsonb` (JSON Binary). Both accept valid JSON input, as covered in the [official PostgreSQL JSON types documentation](https://www.postgresql.org/docs/current/datatype-json.html), but they behave very differently under the hood.

| Feature | `json` | `jsonb` |
| :--- | :--- | :--- |
| Storage format | Exact copy of the input text | Decomposed binary format |
| Whitespace & key order | Preserved as written | Stripped; keys are reordered |
| Duplicate keys | Kept as written | Last value wins |
| Write speed | Slightly faster (no binary conversion) | Slightly slower on insert |
| Query & read speed | Slower (reparsed on every query) | Much faster (pre-parsed) |
| Indexing support | No GIN index support | Full GIN index support |

As a rule of thumb, default to `jsonb`. Only choose `json` if you have a strict requirement to preserve exact formatting, whitespace, key order, or duplicate keys (for example, auditing raw payloads byte for byte).

## Example quote table with JSONB metadata

If you want to run these examples locally, you can spin up a container in seconds by following the [Postgres with Docker Compose](/blog/2021/12/docker-postgres/) guide or run it on a DB fiddle (link given below).

Continuing with the `quote` table used in [Postgres insert multiple rows](/blog/2024/08/postgres-insert-multiple-rows/) and [Postgres upsert with INSERT ON CONFLICT UPDATE](/blog/2024/12/postgres-insert-on-conflict-update/), let's add a `metadata` column of type `JSONB`:

```sql
CREATE TABLE quote (
    id SERIAL PRIMARY KEY,
    quote VARCHAR(255) NOT NULL UNIQUE,
    author VARCHAR(255) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

Setting `NOT NULL DEFAULT '{}'::jsonb` avoids dealing with `NULL` JSON documents when a quote has no metadata yet. Now let's insert a few programming quotes with nested `source` objects, `tags` arrays, boolean flags, and numeric values:

```sql
INSERT INTO quote (quote, author, metadata) VALUES
(
    'Any fool can write code that a computer can understand. Good programmers write code that humans can understand.',
    'Martin Fowler',
    '{"tags": ["clean-code", "refactoring"], "source": {"book": "Refactoring", "year": 1999}, "verified": true, "likes": 145}'
),
(
    'First, solve the problem. Then, write the code.',
    'John Johnson',
    '{"tags": ["problem-solving", "basics"], "source": {"book": null, "year": 1985}, "verified": false, "likes": 89}'
),
(
    'Simplicity is prerequisite for reliability.',
    'Edsger W. Dijkstra',
    '{"tags": ["architecture", "simplicity"], "source": {"book": "EWD498", "year": 1975}, "verified": true, "likes": 210}'
),
(
    'There are only two hard things in Computer Science: cache invalidation and naming things.',
    'Phil Karlton',
    '{"tags": ["architecture", "naming"], "source": {"book": "Netscape Memo", "year": 1996}, "verified": true, "likes": 320}'
),
(
    'Controlling complexity is the essence of computer programming.',
    'Brian Kernighan',
    '{"tags": ["architecture", "clean-code"], "source": {"book": "Software Tools", "year": 1976}, "verified": true, "likes": 175}'
);
```

With this table ready, let's look at the most useful ways to query `metadata`.

## Querying JSONB data in Postgres

PostgreSQL provides a rich set of [JSON functions and operators](https://www.postgresql.org/docs/current/functions-json.html). Knowing a handful of them covers almost every day-to-day query.

### Extracting fields with arrow operators

The two operators you will reach for most often are `->` and `->>`:

* `->` extracts a JSON object field or array element and returns it **as `jsonb`** (useful for chaining deeper lookups).
* `->>` extracts the same value and returns it **as `text`** (needed for comparisons, pattern matching, or type casting).

Here is a query that reads `likes` and filters rows with more than 150 likes:

```sql
SELECT
    author,
    metadata->>'verified' AS is_verified,
    (metadata->>'likes')::int AS likes
FROM quote
WHERE (metadata->>'likes')::int > 150
ORDER BY likes DESC;
```

Notice the `::int` cast on `metadata->>'likes'`. Because `->>` always returns `text`, comparing `'89' > '150'` without casting would do a string comparison instead of a numeric one, returning the wrong result.

If a key might be missing on some rows, you can wrap the extracted field with `COALESCE` to provide a fallback value (covered in detail in [PostgreSQL COALESCE with examples](/blog/2023/07/postgresql-coalesce/)):

```sql
SELECT
    author,
    COALESCE(metadata->>'category', 'general') AS category
FROM quote;
```

### Querying nested JSONB objects

To read a nested field like `source.book`, you can chain `->` and `->>`, or use the path operator `#>>`:

```sql
SELECT
    author,
    metadata->'source'->>'book' AS book_chained,
    metadata #>> '{source,book}' AS book_path
FROM quote
WHERE metadata #>> '{source,book}' IS NOT NULL;
```

Both expressions return the same `text` value. Using `#>> '{source,book}'` stays much cleaner when you are three or four levels deep inside a JSON payload. You can also combine it with `ILIKE` for case-insensitive matching, just like a regular text column in [how to use LIKE in PostgreSQL](/blog/2023/01/postgres-like/):

```sql
SELECT author, metadata #>> '{source,book}' AS book
FROM quote
WHERE metadata #>> '{source,book}' ILIKE '%refactor%';
```

### Filtering with containment and key existence operators

When filtering rows by exact JSON structure or values, prefer the containment operator `@>` over `->>` whenever possible. Containment checks whether the left `jsonb` document contains the right `jsonb` fragment:

```sql
SELECT author, quote
FROM quote
WHERE metadata @> '{"verified": true, "tags": ["architecture"]}';
```

That single condition finds every verified quote whose `tags` array includes `"architecture"`. Better yet, `@>` can use a GIN index directly, which you will set up in the indexing section below.

PostgreSQL also offers three key-existence operators:

* `?` checks whether a single top-level key (or top-level array element) exists.
* `?|` checks whether **any** of the listed keys exist.
* `?&` checks whether **all** of the listed keys exist.

For example, to find quotes whose `tags` array contains either `"clean-code"` or `"simplicity"`:

```sql
SELECT author, metadata->'tags' AS tags
FROM quote
WHERE metadata->'tags' ?| ARRAY['clean-code', 'simplicity'];
```

### Querying JSONB arrays

A common requirement is aggregating or searching across elements stored inside a JSONB array. Using `jsonb_array_elements_text` unnests the array into individual text rows so you can use standard SQL `GROUP BY` and `COUNT`:

```sql
SELECT
    tag,
    COUNT(*) AS quote_count
FROM quote,
     LATERAL jsonb_array_elements_text(metadata->'tags') AS tag
GROUP BY tag
ORDER BY quote_count DESC, tag ASC;
```

You can also index into a specific position with `-> 0` (zero-based) or `->> -1` (the last element in the array).

You can try all the above examples on this [DB fiddle](https://www.db-fiddle.com/f/8rxkkYGVgYR3wp1aRVje3f/4). Which looks like the below when executed:

<img class="center" src="/images/postgres-jsonb/02postgres-jsob-on-db-fiddle.jpg" loading="lazy" title="Postgres JSONB query examples executed on DB Fiddle" alt="Postgres JSONB query examples executed on DB Fiddle">

In the next section, you will learn how to update jsonb fields in place.

## Updating JSONB fields in place

You do not have to read a JSON document into your application, modify it in memory, and write the whole string back. Postgres gives you three clean ways to modify `JSONB` columns directly in SQL.

To merge or overwrite top-level keys, use the concatenation operator `||`:

```sql
UPDATE quote
SET metadata = metadata || '{"featured": true}'::jsonb
WHERE author = 'Martin Fowler'
RETURNING author, metadata;
```

To update a nested value at a specific path, use `jsonb_set(target, path, new_value, create_if_missing)`:

```sql
UPDATE quote
SET metadata = jsonb_set(metadata, '{source,year}', '2018'::jsonb, true)
WHERE author = 'Martin Fowler'
RETURNING author, metadata->'source' AS source;
```

To delete a top-level key, use `-`. To delete a nested key, use `#-`:

```sql
UPDATE quote
SET metadata = metadata - 'featured'
WHERE author = 'Martin Fowler';

UPDATE quote
SET metadata = metadata #- '{source,book}'
WHERE author = 'John Johnson';
```

## Indexing JSONB with GIN and B-tree indexes

Querying five rows is instant no matter what you write. On a production table with hundreds of thousands of rows, querying an unindexed `JSONB` column forces Postgres to scan every row on disk (`Seq Scan`).

To see a GIN (Generalized Inverted Index) in action, generate 100,000 synthetic rows so the query planner actually prefers an index over a sequential scan:

```sql
INSERT INTO quote (quote, author, metadata)
SELECT
    'Sample programming quote #' || gs,
    'Author ' || (gs % 500),
    jsonb_build_object(
        'tags', CASE WHEN gs % 20 = 0 THEN '["architecture", "clean-code"]'::jsonb ELSE '["general"]'::jsonb END,
        'source', jsonb_build_object('book', 'Book ' || (gs % 100), 'year', 1970 + (gs % 55)),
        'verified', (gs % 10 = 0),
        'likes', (gs % 500)
    )
FROM generate_series(1, 100000) AS gs;

ANALYZE quote;
```

Now run `EXPLAIN ANALYZE` on a containment query before adding an index:

```sql
EXPLAIN ANALYZE
SELECT id, author
FROM quote
WHERE metadata @> '{"tags": ["architecture"], "verified": true}';
```

Without an index, the query plan shows a `Seq Scan on quote`, reading all 100,000+ rows to check the `metadata` filter.

### Default GIN index vs jsonb_path_ops

Create a GIN index on `metadata`:

```sql
CREATE INDEX idx_quote_metadata_gin
ON quote
USING GIN (metadata);
```

When you re-run the same `EXPLAIN ANALYZE` query, Postgres switches from a `Seq Scan` to a `Bitmap Index Scan` using `idx_quote_metadata_gin` followed by a `Bitmap Heap Scan`, cutting execution time dramatically because only matching rows are fetched from the table.

Postgres ships with two GIN operator classes for `jsonb`:

1. **`jsonb_ops` (default):** Indexes every key and value separately. Supports `@>`, `?`, `?|`, and `?&`.
2. **`jsonb_path_ops`:** Stores hashes of full key-value paths instead of separate entries. It creates a noticeably smaller index and runs faster, **but only supports `@>` (and `@?` / `@@` jsonpath queries)**, not the `?` key-existence operators.

If your application filters almost exclusively with `@>`, `jsonb_path_ops` is usually the better choice:

```sql
CREATE INDEX idx_quote_metadata_path_ops
ON quote
USING GIN (metadata jsonb_path_ops);
```

### B-tree expression index for range queries

A common gotcha with GIN indexes is that they do **not** speed up range comparisons (`>`, `<`, `BETWEEN`) or `ORDER BY` on extracted fields like `(metadata->>'likes')::int > 450`.

When you have one or two hot fields inside a `JSONB` column that need range filtering or sorting, create a B-tree expression index on the exact expression your query uses:

```sql
CREATE INDEX idx_quote_metadata_likes
ON quote (((metadata->>'likes')::int));
```

Now queries filtering with `WHERE (metadata->>'likes')::int > 450` or sorting with `ORDER BY (metadata->>'likes')::int DESC` can use `idx_quote_metadata_likes` directly.

## When to use JSONB and when to avoid it

`JSONB` is versatile, but stuffing your entire database schema into one `data JSONB` column will hurt you later. Here is a practical way to decide where it belongs:

**Good use cases for JSONB:**
* Sparse or optional attributes that vary per record (for example, product specs across different categories).
* Third-party webhook payloads, API responses, or structured LLM outputs where the schema evolves frequently.
* User preferences, UI settings, and lightweight tags or metadata.

**Stick to standard relational columns when:**
* You need foreign keys, `NOT NULL` constraints per field, or strict data types enforced at the database layer.
* The field is used constantly in `JOIN`s, `GROUP BY`, or numeric aggregations.
* Storage efficiency matters at large scale (repeating long JSON key names on millions of rows adds storage overhead compared to normal columns).

Often the cleanest design is a hybrid: keep core identifiers, relationships, and frequently aggregated fields as regular columns, and put flexible attributes into a `metadata JSONB` column.

## Conclusion

PostgreSQL's `JSONB` gives you the flexibility of document storage without giving up ACID transactions, joins, or strong relational modeling. In this guide, you learned why `JSONB` beats `JSON` for almost every workload, how to extract and filter nested objects and arrays using `->`, `->>`, `#>>`, `@>`, and `jsonb_array_elements_text`, how to update keys in place with `||` and `jsonb_set`, and how to keep queries fast with GIN (`jsonb_ops` and `jsonb_path_ops`) and B-tree expression indexes.

If you want to connect these queries to a real backend, check out the [Node.js PostgreSQL tutorial](/blog/2021/01/nodejs-postgresql-tutorial/) or learn how to combine inserts and updates in [How to Upsert Data in Postgres Using INSERT ON CONFLICT UPDATE](/blog/2024/12/postgres-insert-on-conflict-update/). Happy querying!
