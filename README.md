# Xennic Finance

Xennic Finance is an independent, Persian-first accounting and contracting management system for Zar Noor Niroo Yekta (Xennic).

This repository currently contains the Phase 1 foundation: backend architecture, authentication and authorization skeleton, database schema, frontend application shell, development tooling, and CI. Accounting, contracting, project-finance, and tax-submission workflows are intentionally not implemented yet.

## Phase 1 scope

- Modular monolith backend with NestJS and TypeScript
- React 19 + TypeScript + Vite single-page frontend
- Full RTL Persian interface
- Server-side session authentication with Argon2id password hashing
- Role and permission guards
- Independent PostgreSQL database and Prisma migrations
- Docker Compose for local development and integration testing
- GitHub Actions CI
- Architecture decision records and engineering documentation

## Prerequisites

- Node.js 22.22.x
- npm 10.x
- Docker and Docker Compose (only for container-based development/testing)

## Local development

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run dev
npm run dev:web
```

The API listens on `http://localhost:3000`; Vite serves the frontend on `http://localhost:5173`.

Create the first owner only when the database is empty:

```bash
XENNIC_OWNER_EMAIL="owner@example.com" \
XENNIC_OWNER_PASSWORD="a-long-random-password" \
npm run seed:owner
```

The owner password is read from the environment and is never written to the repository.

## Scripts

- `npm run build` builds both applications
- `npm test` runs backend and frontend tests
- `npm run lint` runs static checks
- `npm run db:migrate` applies Prisma migrations
- `npm run db:generate` regenerates the Prisma client
- `npm run docker:up` starts the local Compose stack

## Documentation

See `ARCHITECTURE.md`, `SECURITY.md`, `DEPLOYMENT.md`, `DEVELOPMENT.md`, `TESTING.md`, and `docs/adr/`.

## Status

This is foundation work, not a production accounting release. The accounting engine, contract and project modules, financial reports, and tax integration are planned for later phases and must not be treated as implemented.
