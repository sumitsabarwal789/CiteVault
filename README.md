# CiteVault

Upload a document, ask questions about it, and get answers that cite the passages they come from.

TypeScript monorepo (npm workspaces):

| Path | What it is |
| --- | --- |
| `apps/api` | Fastify API: auth, uploads, hybrid search, streaming chat. Also the ingestion worker (`src/worker.ts`). |
| `apps/web` | Next.js (App Router) + Tailwind: sign-in, documents, chat. |
| `db/migrations` | Plain SQL migrations, applied in order by `npm run db:migrate`. |
| `evals` | RAG eval dataset and runner. |

## Run it locally

Requires Node 22.12+ and Docker.

### Everything in Docker (simplest)

```bash
cp .env.example .env            # then set AUTH_JWT_SECRET (command is in the file)
npm run up                      # builds and (re)starts everything; run again after code changes
```

The web app is at http://localhost:3000 and the API at http://localhost:4000. `npm run logs` follows
the API, worker and web logs; `npm run down` stops everything (your data is kept). The containers read
`.env`, with the service addresses overridden to point at each other.

### Developing with hot reload

```bash
npm install
cp .env.example .env            # then set AUTH_JWT_SECRET (command is in the file)
npm run services:up             # just Postgres 17 + pgvector, Redis, SeaweedFS (S3)
npm run db:migrate
```

Pick a model provider in `.env`:

- **Cloud** (default): set `CLOUD_LLM_API_KEY`. Any OpenAI-compatible API works via `CLOUD_LLM_BASE_URL`.
- **Ollama**: `LLM_PROVIDER=ollama`, then `ollama pull qwen3-embedding:4b` and `ollama pull llama3.1`.
- **Both**: `LLM_PROVIDER=auto`, with the two Ollama models above and a cloud key. The cloud model writes
  the answers. If it's offline, over its limit or slow to start, Ollama answers instead, and the cloud is
  tried again after a minute. Ollama does all the embedding, so it has to be running either way.

Sign up with email and password at http://localhost:3000/signup. GitHub/Google sign-in is optional:
create an OAuth app and put its ID and secret in `.env`.
Callback URLs: `http://localhost:4000/auth/github/callback` and `http://localhost:4000/auth/google/callback`.

For the admin dashboard, set `ADMIN_EMAIL` in `.env` to your account's email, restart the API and open
http://localhost:3000/admin. Create that account before anyone else can reach the app, because sign-up
doesn't check who owns an email address.

Then, in three terminals:

```bash
npm run dev:api                          # http://localhost:4000
npm run dev:worker -w @citevault/api     # processes uploads
npm run dev:web                          # http://localhost:3000
```

Without OAuth set up, `npm run token:dev -w @citevault/api -- you@example.com` prints a one-hour
bearer token for API calls.

### Adding UI components

The web app uses [shadcn/ui](https://ui.shadcn.com) (Radix). Colors are set in `app/globals.css`. Run these from `apps/web`:

```bash
npx shadcn@latest add dialog                  # from shadcn, into components/ui
npx @21st-dev/cli login                       # once, for 21st.dev
npx @21st-dev/cli find "file upload" --type component
npx @21st-dev/cli add <author>/<component>    # free accounts have a small daily limit
```

`.21st/` describes the app's design to 21st's search. After changing colors or adding components, run
`npx @21st-dev/cli init --design-context --refresh`.

## Deploying to Vercel

Set up for one person. The website and the API are one Vercel project at one address. There's no worker or
Redis: uploads are processed right after they arrive, and files are kept in the Postgres database.

1. In Vercel, import the repo and set **Root Directory** to `apps/web`.
2. Under Storage, create a **Neon** Postgres database and connect it to the project. This adds `DATABASE_URL`.
3. Add the variables in `.env.vercel.example`, then deploy (or redeploy). Each build applies new migrations.
4. Open `https://<your site>/api/health`. It should say `"status":"ok"`.
5. **Sign up straight away** with your `ADMIN_EMAIL`. Nobody else can create an account, but the email isn't
   verified, so be the first to use it. Choose a long password.

Good to know:

- Files can be up to 4 MB, because Vercel refuses larger requests.
- Documents on your computer aren't copied over. Upload them again.
- If processing is cut off, the document shows as failed after about 10 minutes. Delete it and upload it again.
- Changing the embedding model means uploading every document again.
- Preview deployments use the same database if you connect it to them. Connect it to Production only to avoid that.

To run it with a separate API and worker instead, use `apps/api/Dockerfile` (worker: `node dist/worker.js`,
migrations: `node dist/db/migrate.js`) with `NODE_ENV=production`. Don't put `docker-compose.yml` on a public
server as it is: it uses development passwords and opens the database ports.

## Checks

```bash
npm run lint
npm run typecheck
npm test                                 # needs services:up + db:migrate
curl http://localhost:4000/health        # 200 when Postgres, Redis and storage are reachable
EVAL_TOKEN=<token> npm run eval          # needs API + worker running and a model configured
```

## How it works

**Upload → ingest.** `POST /v1/documents` (PDF, TXT, Markdown) checks the file type from its bytes,
stores the file under `users/{userId}/documents/{docId}/source` and queues a BullMQ job. The worker
extracts text page by page, splits it into chunks that never cross a page (about 2,000 characters,
200 overlap), embeds them, and writes them in one transaction. Files that can never be parsed fail
straight away; other errors retry three times with backoff.

**Ask.** `POST /v1/documents/:docId/chat` embeds the question, runs hybrid search (pgvector cosine
plus Postgres full text, combined with Reciprocal Rank Fusion) inside that one document, and streams
the answer as server-sent events: `sources`, then `delta`s, then `done` with the citations. If
nothing relevant is found, it refuses without calling the model. Answers are labelled CiteVaultAI; only
the admin is also sent the name of the model that wrote them.

**Check a citation.** For PDFs, each citation in an answer is a page pill (p. 2). Clicking it opens the
original file from `GET /v1/documents/:docId/file` beside the chat, scrolls to the page, and highlights
the passage the model was given. The sentence closest to the answer gets a stronger highlight; that
one is picked by word overlap, so treat it as a pointer.

**Tenancy.** Every route needs a session unless it's marked public. Every data-access helper takes a
`TenantScope` that only the auth plugin can create, and filters on `user_id`. Chunks reference
`documents(id, user_id)` as a pair, so a chunk can't belong to another user's document.
Another user's document returns 404.

**Sessions.** Email and password sign-in (scrypt hashes, constant-time checks, the same error for
unknown emails and wrong passwords, 10 attempts per minute per IP) or GitHub/Google OAuth (state plus
PKCE, state is single-use and stored in Redis). Either way the API issues an HS256 JWT in an httpOnly, SameSite=Lax cookie. API clients can send the same JWT as a bearer token.
Cookie-authenticated writes must come from `WEB_ORIGIN` (CSRF check). Rate limits are per user or
per IP and stored in Redis.

**Token caps.** Each user has a daily embedding cap and a daily generation cap
(`DAILY_EMBEDDING_TOKEN_CAP`, `DAILY_GENERATION_TOKEN_CAP`), reset at midnight UTC. Search, chat and
ingestion reserve an estimate before calling a model and correct it to the real usage afterwards.
Search and chat return 429 `DAILY_TOKEN_CAP` when the estimate doesn't fit. A document that doesn't fit is
marked failed before any of it is embedded.

**Storage.** An S3 adapter works with AWS S3, R2, SeaweedFS and others. Local dev and CI use
SeaweedFS because MinIO no longer publishes community images. There's also a local-disk adapter for
development, which is refused in production.

## Configuration notes

- `EMBEDDING_DIM` must match `vector(N)` on `document_chunks.embedding`; the API and worker refuse
  to start otherwise. Change both together with a new migration, and rebuild the HNSW index.
- On pgvector 0.8+ search uses `hnsw.iterative_scan`; older versions fall back to a larger `ef_search`.
- Set `CLOUD_LLM_EMBED_SEND_DIMENSIONS=false` for providers that reject the `dimensions` field.
