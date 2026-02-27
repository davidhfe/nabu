# Nabu — Claude Working Instructions

## How This Project Works

This project uses a self-directed workflow. At the start of each session:

1. **Read the spec** — `SPEC.md` defines what we're building
2. **Read your memory** — Check your memory files for what's been done and current state
3. **Decide what to do next** — Pick the next logical step. Don't plan too far ahead.
4. **Do it** — Implement, test, review, fix. One meaningful chunk per session.
5. **Update memory** — Record what you did and what's next. Keep it factual, not speculative.

## Decision-Making Guidelines

**Picking what to do next:**
- What's the most foundational unbuilt thing? Build that.
- If something is built but untested, test it.
- If tests reveal issues, fix them before moving on.
- If the architecture feels wrong after building on it, stop and refactor.
- Don't gold-plate. Get it working, then move on. Polish comes later.

**When to test:**
- After building any new backend endpoint or data processing logic
- After connecting frontend to a new backend feature
- When something feels fragile or has edge cases
- Write tests alongside code, not as an afterthought

**When to refactor/review:**
- When you notice you're copy-pasting code
- When adding a feature requires touching too many files
- When the code doesn't match the patterns established earlier
- Keep it lightweight — refactor to unblock, not to achieve perfection

**When to update the spec:**
- If you discover a requirement is wrong or missing, update SPEC.md
- If you make an architectural decision not covered in the spec, document it
- The spec is a living document, not a contract

## Tech Stack

- **Backend**: Go, Chi router, pure Go NetCDF parsing (CGo fallback if needed)
- **Frontend**: Vite, React, TypeScript (strict), Tailwind CSS
- **Testing**: Go's built-in testing, Vitest for frontend
- **Build**: Standard go build, Vite for frontend

## Project Structure

```
nabu/
├── SPEC.md          # What we're building
├── CLAUDE.md        # How to work (this file)
├── server/          # Go backend
│   ├── main.go
│   ├── go.mod
│   └── internal/    # All packages under internal/
├── client/          # Vite + React frontend
│   ├── src/
│   └── ...
├── testdata/        # Sample .nc files
└── scripts/         # Dev scripts
```

## Conventions

- Go code uses standard `gofmt` formatting
- Go packages go under `server/internal/` — no public API surface
- Frontend components are in `client/src/components/`, one directory per component
- API types shared between frontend and backend should be documented clearly
- Error handling: Go errors are returned, not panicked. Frontend shows user-friendly errors.
- Commit messages are descriptive and reference what changed functionally

## Running the Project

- Backend: `cd server && go run .` (default port 8080)
- Frontend: `cd client && npm run dev` (Vite dev server, proxied to backend)
- Both: `scripts/dev.sh` (if it exists)

## Key Reminders

- This is a local-first tool. No auth, no multi-user, no deployment complexity.
- Performance matters for the slice/render loop. Profile before optimizing.
- The goal is to replace Panoply. Keep that UX bar in mind.
- When in doubt, look at what Panoply does and make it better.
