# Contributing to TWENO

Thank you for helping improve TWENO!

## Local Setup

1. Fork and clone the repository.
2. Install Node.js 18+ (22+ recommended for built-in `node:sqlite`).
3. Run `npm install`.
4. Copy `.env.example` to `.env` and fill in your local development settings.
5. Run `npm run seed` to initialize a fresh SQLite database.
6. Run `npm start` to launch the server at `http://localhost:4000`.

## Before Submitting a Pull Request

- Never commit `.env`, SQLite databases, uploaded media, or API credentials.
- Run `npm test` and `npm run release:build` (secret-free release check).
- Keep database migrations idempotent inside `server/database/db.js`.
- Follow parameterized SQL queries and enforce `organization_id` tenant scoping on all routes.
