# Research Agent

An AI research assistant that plans searches over academic papers and the web, lets you review the plan, and then answers your question with cited sources.

The app is split into a FastAPI backend that runs a [LangGraph](https://langchain-ai.github.io/langgraph/) agent and a React + TypeScript frontend. Answers are generated **only** from retrieved context, and every claim is expected to carry a citation.

## Features

- **Agentic planning** — rewrites your question into a standalone query and breaks it into paper and web search tasks.
- **Human-in-the-loop review** — the graph pauses so you can edit the plan before any searching happens.
- **Academic paper search** — finds open-access papers on [OpenAlex](https://openalex.org/), downloads the PDFs, chunks and indexes them, then retrieves the relevant passages.
- **Web search** — retrieves recent or non-academic information via Tavily.
- **Cited answers** — synthesizes a response from retrieved documents only, with numbered citations.
- **Streaming** — resuming a reviewed plan streams the answer over Server-Sent Events.
- **Auth** — local email/password plus Google and GitHub OAuth2, with JWT access and refresh tokens.
- **Persistent threads** — conversations are checkpointed in PostgreSQL and listed per user.

## Architecture

```mermaid
---
config:
  flowchart:
    curve: linear
---
graph TD;
	__start__([<p>__start__</p>]):::first
	create_plan(create_plan)
	human_feedback(human_feedback<hr/><small><em>__interrupt = before</em></small>)
	search(search)
	synthesize_answer(synthesize_answer)
	summarize_conversation(summarize_conversation)
	__end__([<p>__end__</p>]):::last
	__start__ --> create_plan;
	create_plan --> human_feedback;
	human_feedback -.-> create_plan;
	human_feedback -.-> search;
	search --> synthesize_answer;
	synthesize_answer -.-> __end__;
	synthesize_answer -.-> summarize_conversation;
	summarize_conversation --> __end__;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

## Tech stack

| Layer    | Stack |
| -------- | ----- |
| Backend  | Python 3.11+, FastAPI, LangGraph, LangChain, PostgreSQL, Chroma, SQLite |
| Models   | Groq (chat), Cloudflare Workers AI (embeddings) |
| Frontend | React 19, TypeScript, Vite, MUI, Zustand, React Router |
| Infra    | Docker Compose, Nginx |

## Project layout

```
server/
  main.py            FastAPI app, CORS, lifespan, DB bootstrap
  agent/             LangGraph graphs, state, prompts, tools, paper indexing
  auth/              Local + OAuth2 auth, JWT, password hashing
  chat/              Thread and chat endpoints, SSE streaming
  utils/             Settings, database pool, dependencies, error handlers
client/
  src/components/    Chat UI, plan review, auth screens
  src/services/      API client, SSE handling, token refresh
  src/store/         Zustand stores (auth, threads)
tests/               pytest suites mirroring server/agent and server/
agent_docs/          In-depth docs: agent flow, streaming, retrieval, testing
data/                Runtime data: Chroma DB and SQLite (not committed)
```

## Getting started

### Prerequisites

- [uv](https://docs.astral.sh/uv/) for Python dependencies
- Node.js 20+ and npm
- PostgreSQL (or use the bundled Docker setup)
- Docker (only needed for the container setup or the test suite)

### 1. Configure environment

Create `server/.env` (see `server/.env.example`). At minimum you need a database, JWT/session secrets, and the model/search API keys:

```dotenv
# Database
POSTGRES_URI=postgresql://postgres:example@localhost:5432/postgres

# Auth
JWT_SECRET_KEY=change-me
JWT_ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=30
REFRESH_TOKEN_EXPIRE_DAYS=7
SESSION_SECRET_KEY=change-me-too

# OAuth2 (optional)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
FRONTEND_URL=http://localhost:5173

# Models and search
GROQ_API_KEY=
TAVILY_API_KEY=
OPENALEX_API_KEY=            # optional, raises OpenAlex rate limits
CLOUDFLARE_ACCOUNT_ID=       # required for paper embeddings
CLOUDFLARE_API_KEY=
```

### 2. Run the backend
```bash
cd server
uv sync
uv run uvicorn main:app --reload --port 8000
```

### 3. Run the frontend

```bash
cd client
npm install
npm run dev
```

## Build using Docker

```bash
docker compose up --build
```
