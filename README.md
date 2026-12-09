# Pipes

TypeScript daily pipe puzzle with a Bun API and PostgreSQL.

## Docker

Requires Docker.

```sh
cp .env.example .env
cp compose.override.example.yaml compose.override.yaml
```

Set `POSTGRES_PASSWORD` and `SESSION_SECRET` to different random values in `.env`
(`SESSION_SECRET` needs at least 32 characters), then start:

```sh
docker compose up --build -d --wait
```

Open http://localhost:3000.

The ignored override publishes the local port. `HTTP_PORT` is optional and defaults to 3000.

Stop with `docker compose down`. Game data stays in the Docker volume.

## Local development

Requires Node 20.19+, Bun 1.3+, and PostgreSQL 18. Copy `.env.example` to `.env`
and set the two secrets as above.

For a local database, use an existing PostgreSQL server with a `pipes` user and
database, or run just PostgreSQL in Docker:

```sh
docker run -d --name pipes-postgres --env-file .env -e POSTGRES_USER=pipes -p 127.0.0.1:5432:5432 -v pipes-local-postgres:/var/lib/postgresql postgres:18-alpine
```

Add these settings to `.env`, matching your database credentials. `PGPASSWORD`
must match `POSTGRES_PASSWORD` when using the container above.

```dotenv
PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=pipes
PGUSER=pipes
PGPASSWORD=your-postgres-password
PORT=3000
```

Run from the project directory:

```sh
npm ci
bun --watch src/server/server.ts
```

The API loads `.env` and applies migrations automatically. In another terminal:

```sh
npm run dev
```

Open http://localhost:4173. Vite forwards API requests to Bun on port 3000.
Developer controls are excluded by default. Set `VITE_DEV_TOOLS=true` in `.env`
and restart Vite and Bun, or rebuild Docker, to include them.
If you change `PORT`, set `HTTP_PORT` to the same value for the Vite proxy.
To serve the production frontend through Bun instead, run `npm run build`
and open http://localhost:3000.

Stop local processes with Ctrl+C. Stop/restart the database with
`docker stop pipes-postgres` / `docker start pipes-postgres`; its volume keeps the data.

With Bun installed, `npm run check` runs linting, formatting, tests, type checking, and a production build.

For browser tests, run `npx playwright install chromium` once, then `npm run browser:test`
(requires Docker for an isolated test database and API).

## Host through Cloudflare Tunnel

`PUBLIC_ORIGIN` sets canonical and social preview URLs during the build.
HTTPS origins also enable secure cookies automatically. Rebuild and redeploy after changing it.

Run the Docker stack on your VM. Bun serves both the built frontend and `/api`
on port 3000. Set the public hostname in the VM's `.env`:

```dotenv
PUBLIC_ORIGIN=https://pipes.example.com
```

Leave `VITE_DEV_TOOLS` unset or `false` for public builds. In Dokploy, select only
`compose.yaml` and route the domain to service `api`, container port `3000`.
The base file does not publish a host port. For a standalone deployment:

```sh
docker compose -f compose.yaml up --build -d --wait
```

With Dokploy, point the Tunnel route to its Traefik proxy over HTTP and leave
Dokploy HTTPS disabled. For a standalone stack, attach `cloudflared` to the app's
Docker network (`pipes_default` by default) and route to `http://api:3000`.

Open `https://pipes.example.com`. Cloudflare handles public HTTPS; Bun can use
HTTP behind the tunnel. The frontend and API share this hostname, so no Pages,
Workers, Caddy, or separate API hostname is needed.
