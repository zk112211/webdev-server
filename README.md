# webdev-server

Express server for CS5610 Kambaz (Lab 5 + Kambaz API).

```
npm install
npm run dev   # http://localhost:4000
```

## Pazza (final project)

Pazza posts, answers, follow-ups and folders are stored in MongoDB; users,
courses and enrollments still come from the in-memory JSON database.

`.env` settings:

```
DATABASE_CONNECTION_STRING=mongodb://127.0.0.1:27017/kambaz   # default
GEMINI_API_KEY=...            # enables the AI answer draft and duplicate check
GEMINI_MODEL=gemini-4-hydrogen      # optional, answer drafts; falls back to 3.5-flash, 3.5-flash-lite
GEMINI_FAST_MODEL=gemini-3.5-flash  # optional, duplicate check; falls back to 3.5-flash-lite
```

`npm run dev` sets `NODE_USE_ENV_PROXY=1` so Node's fetch (used by the Gemini SDK)
honors `HTTPS_PROXY` when you are behind a local proxy; it does nothing without one.

Local MongoDB via Docker:

```
docker run -d --name kambaz-mongo -p 27017:27017 -v kambaz-mongo-data:/data/db mongo:8
```
