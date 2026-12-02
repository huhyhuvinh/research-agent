from contextlib import asynccontextmanager

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

from agent.graphs.research import research_graph
from utils.config import settings


SETUP_STATEMENTS = [
    "CREATE EXTENSION IF NOT EXISTS pgcrypto",
    """
    CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email TEXT UNIQUE NOT NULL,
        hashed_password TEXT,
        provider TEXT NOT NULL DEFAULT 'local',
        provider_id TEXT,
        created_at TIMESTAMP DEFAULT now()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS threads (
        thread_id UUID PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT 'Untitled',
        created_at TIMESTAMP DEFAULT now()
    )
    """,
]


@asynccontextmanager
async def lifespan_db(app):
    async with AsyncConnectionPool(
        conninfo=settings.postgres_uri,
        max_size=10,
        kwargs={
            "autocommit": True,
            "prepare_threshold": 0,
            "row_factory": dict_row,
        },
    ) as pool:
        await pool.wait()

        async with pool.connection() as conn:
            for statement in SETUP_STATEMENTS:
                await conn.execute(statement)

        app.state.pool = pool
        checkpointer = AsyncPostgresSaver(pool)
        await checkpointer.setup()
        app.state.graph = research_graph(checkpointer=checkpointer)
        yield
