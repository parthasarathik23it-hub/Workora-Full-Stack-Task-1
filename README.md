# Quick Notes

A small notes app: an Express API that keeps notes in a JSON file, and a page that lists, adds and deletes them with fetch(), without reloading.

**Live app:** PASTE YOUR RENDER LINK HERE

**Built for:** Workora Full Stack Development, Task 1 (Quick Note Application)

<img width="1750" height="736" alt="image" src="https://github.com/user-attachments/assets/9860a585-40b7-4de5-a4e3-4528efc7c66a" />


## What it does

- Add a note of up to 500 characters; it appears at the top straight away
- Edit any note inline (`PATCH /api/notes/:id`) and see edited status
- Delete a note with an instant Undo toast notification
- Search notes live as you type
- Clear server and offline error messages shown on the page with retry support
- Works cleanly on phones and laptops

## Start it on your computer

1. Install Node.js 22 or newer.
2. In this folder, run `npm install`.
3. Run `npm run dev` and open http://localhost:3000.

## API

| Method | Address | What it does |
|---|---|---|
| GET | /api/health | Health check returning status, note count, and uptime |
| GET | /api/notes | Every note, newest first |
| POST | /api/notes | Adds a note. Send `{ "text": "..." }`. Answers 201, or 400 with an error |
| PATCH | /api/notes/:id | Updates a note's text. Send `{ "text": "..." }`. Answers 200, 400, or 404 |
| DELETE | /api/notes/:id | Deletes a note. Answers 204, or 404 |

Every error comes back as JSON: `{ "error": "what went wrong" }`.

## How I checked it

- `npm test` runs the unit and integration test suite (`tests/app.test.js`) covering atomic file writes, concurrency, validation, security headers, and CRUD persistence.
- `npm run check` (`check-api.mjs`) passes all 11 API contract checks against the local server (run `node check-api.mjs https://your-app.onrender.com` after deploying).
- ADD ONE OR TWO LINES ON WHAT YOU TESTED BY HAND IN THE BROWSER (no-reload save/edit/delete, Undo toast, live search, spaces-only error, `<b>tags</b>` rendered as plain text, 80-letter wrap, restart persistence, and 375 px mobile layout).

## What this project taught me

<!-- Personalize these 2-3 sentences in your own words before submitting -->
Building the Express `POST` and `DELETE` routes alongside `fetch()` handlers taught me how status codes (`201`, `204`, `400`, `404`) drive UI updates and error messages without reloading the page. Re-validating note length and whitespace on the server and rendering text with `textContent` reinforced why input checks and XSS safety belong on both sides. Next, I would replace the JSON file store with SQLite or PostgreSQL so notes persist across hosting restarts, and add note editing via `PATCH /api/notes/:id`.
