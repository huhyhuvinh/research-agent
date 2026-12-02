import json
import pytest
import pytest_asyncio
from testcontainers.postgres import PostgresContainer
from psycopg_pool import AsyncConnectionPool
from psycopg.rows import dict_row
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from fastapi.testclient import TestClient
from urllib.parse import urlparse
from unittest.mock import AsyncMock, MagicMock, patch
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from server.utils.database import SETUP_STATEMENTS
from server.agent.graphs.research import research_graph
from server.main import app
from server.utils.deps import get_pool, get_graph, get_current_user
from server.auth.security import create_access_token


class FakeLLM:
    def __init__(self, *args, **kwargs):
        self.temperature = kwargs.get("temperature", 0)
        self._schema = None
        self._call_count = 0

    def with_structured_output(self, schema):
        self._schema = schema
        return self

    def invoke(self, messages):
        self._call_count += 1
        if self._schema and ("Plan" in str(self._schema) or "plan" in str(self._schema).lower()):
            from server.agent.state import Plan, Task, PaperQuery
            return Plan(
                question="Test question",
                language="English",
                tasks=[
                    Task(team="web_search", web_query="test query"),
                ],
            )
        # For synthesize_answer and other nodes
        return AIMessage(content="Test answer with citation [1].\n\n[1] https://example.com")

    async def ainvoke(self, messages):
        return self.invoke(messages)


def _parse_postgres_url(url: str) -> str:
    """Convert SQLAlchemy-style URL to libpq connection string."""
    parsed = urlparse(url)
    scheme = "postgresql"
    netloc = parsed.netloc
    path = parsed.path
    return f"{scheme}://{netloc}{path}"


TEST_USER_ID = "00000000-0000-0000-0000-000000000001"
TEST_USER_EMAIL = "test@test.com"


@pytest.fixture(scope="session")
def postgres_container():
    with PostgresContainer("postgres:16", driver="psycopg") as container:
        yield container


@pytest_asyncio.fixture(scope="session")
async def test_pool(postgres_container):
    uri = _parse_postgres_url(postgres_container.get_connection_url())
    async with AsyncConnectionPool(
        conninfo=uri,
        max_size=5,
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
    ) as pool:
        await pool.wait()
        async with pool.connection() as conn:
            for stmt in SETUP_STATEMENTS:
                await conn.execute(stmt)
        yield pool


@pytest_asyncio.fixture(scope="session")
async def test_user(test_pool):
    async with test_pool.connection() as conn:
        await conn.execute(
            "INSERT INTO users (id, email) VALUES (%s, %s) ON CONFLICT (id) DO NOTHING",
            (TEST_USER_ID, TEST_USER_EMAIL),
        )
    yield {"id": TEST_USER_ID, "email": TEST_USER_EMAIL}


@pytest_asyncio.fixture(autouse=True)
async def clean_db(test_pool):
    yield
    async with test_pool.connection() as conn:
        await conn.execute("TRUNCATE threads, users RESTART IDENTITY CASCADE")
        await conn.execute(
            "INSERT INTO users (id, email) VALUES (%s, %s)",
            (TEST_USER_ID, TEST_USER_EMAIL),
        )


@pytest_asyncio.fixture
async def test_graph(test_pool):
    checkpointer = AsyncPostgresSaver(test_pool)
    await checkpointer.setup()
    return research_graph(checkpointer=checkpointer)


@pytest.fixture
def mock_llm(monkeypatch):
    from server.agent.llms import get_llm

    def mock_get_llm(*args, **kwargs):
        return FakeLLM()

    monkeypatch.setattr("agent.llms.get_llm", mock_get_llm)
    monkeypatch.setattr("agent.graphs.research.get_llm", mock_get_llm)
    yield FakeLLM()


@pytest.fixture
def mock_search_tools(monkeypatch):
    from server.agent.tools.web_search import search_web
    from server.agent.tools.academic_search import search_papers
    from server.agent.papers.loader import is_pdf_accessible, load_pdf
    from server.agent.papers.store import is_created, index_paper, retrieve
    from langchain_core.documents import Document

    monkeypatch.setattr("server.agent.tools.web_search.search_web", lambda q, **kw: [{"url": "https://example.com", "content": "Test content"}])
    monkeypatch.setattr("server.agent.tools.academic_search.search_papers", lambda **kw: [{"paper_id": "test:1", "title": "Test Paper", "pdf_url": "https://example.com/paper.pdf"}])
    monkeypatch.setattr("server.agent.papers.loader.is_pdf_accessible", lambda url, **kw: True)
    monkeypatch.setattr("server.agent.papers.loader.load_pdf", lambda path, **kw: [Document(page_content="Test paper content", metadata={"source": path})])
    monkeypatch.setattr("server.agent.papers.store.is_created", lambda pid: False)
    monkeypatch.setattr("server.agent.papers.store.index_paper", lambda pid, title, docs: None)
    monkeypatch.setattr("server.agent.papers.store.retrieve", lambda pid, query, k=5: [Document(page_content="Retrieved content", metadata={"source": pid})])
    yield


@pytest.fixture
def test_app(test_pool, test_graph, test_user, mock_llm, mock_search_tools):
    app.dependency_overrides[get_pool] = lambda: test_pool
    app.dependency_overrides[get_graph] = lambda: test_graph

    async def fake_user():
        return test_user
    app.dependency_overrides[get_current_user] = fake_user

    yield app
    app.dependency_overrides.clear()


@pytest.fixture
def client(test_app):
    return TestClient(test_app)


@pytest.fixture
def auth_headers():
    access_token = create_access_token(TEST_USER_ID)
    return {"Authorization": f"Bearer {access_token}"}
