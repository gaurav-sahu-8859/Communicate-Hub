# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## Artifacts

- **`artifacts/chat`** (`@workspace/chat`) — PulseChat: WhatsApp-style 1:1 real-time chat web app.
  - Stack: React + Vite, Tailwind v4, shadcn UI, wouter, TanStack Query, socket.io-client, `@clerk/react` (auth via Replit-managed Clerk).
  - Routes: `/` (landing → redirects to `/chat` when signed in), `/sign-in`, `/sign-up`, `/chat`.
- **`artifacts/api-server`** (`@workspace/api-server`) — Express 5 API + Socket.IO server.
  - Auth: `@clerk/express` middleware + Clerk reverse proxy at `/__clerk`.
  - REST endpoints (under `/api`): `/healthz`, `/me`, `/users`, `/conversations` (GET/POST), `/conversations/:id/messages` (GET/POST).
  - Socket.IO at `/socket.io`: emits `presence:update`, `message:new`, `typing`. Token-authenticated via Clerk JWT in `auth.token` handshake.
  - In-memory presence map (`src/lib/presence.ts`) tracks online users and last-seen timestamps.

## DB schema (`lib/db/src/schema`)

- `users` — mirror of Clerk users (`clerkId`, `displayName`, `email`, `avatarUrl`, `lastSeenAt`).
- `conversations` — 1:1 chats with a `pairKey` (sorted user-id pair) for idempotent lookup.
- `conversation_members` — per-user join row with `unreadCount` + `lastReadAt`.
- `messages` — append-only, ordered by `createdAt`.
