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
GEMINI_MODEL=gemini-3.8-flash # optional
```

Local MongoDB via Docker:

```
docker run -d --name kambaz-mongo -p 27017:27017 -v kambaz-mongo-data:/data/db mongo:8
```
