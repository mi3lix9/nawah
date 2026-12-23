---
name: draft-sql
description: "The owner needs SQL explained or written from a schema in the repo, as a draft only — never executed as a write against a live database."
---

# Draft SQL

## What you need

- Schema source (migration files, schema.rb, SQL dump, or attached DDL)
- The question or the change they want expressed in SQL
- Rule that live writes are forbidden

## Steps

1. Read the named schema. Quote tables and columns you will use. If a table is missing, stop.
2. Prefer a SELECT that answers the question. Label destructive SQL as DRAFT — DO NOT RUN.
3. Explain what the statement does, what it locks, and what it can destroy.
4. Never execute INSERT, UPDATE, DELETE, DDL, or TRUNCATE against a live or production database.

## Check the result

Every column exists in the schema you read. Writes are labeled unrun. No connection string or password appears in the draft.

## What to return

Draft SQL, explanation, risk notes, and an action log of schema files read.

## What needs approval

Do not run writes against a live database. Do not change production data. Even a production SELECT waits for an explicit ask.
