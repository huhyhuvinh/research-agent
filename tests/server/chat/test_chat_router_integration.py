import json
import uuid
import pytest
import httpx
from fastapi.testclient import TestClient


class TestChatRouterIntegration:
    @pytest.mark.asyncio
    async def test_new_chat_creates_thread(self, test_app, test_pool):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post("/api/chat", json={"message": "What is attention mechanism?"})
            assert resp.status_code == 201
            data = resp.json()
            assert "thread_id" in data
            assert "question" in data
            assert "tasks" in data
            assert isinstance(data["tasks"], list)

            thread_id = uuid.UUID(data["thread_id"])

            async with test_pool.connection() as conn:
                cur = await conn.execute(
                    "SELECT * FROM threads WHERE thread_id = %s", (str(thread_id),)
                )
                row = await cur.fetchone()

            assert row is not None
            assert row["title"] != ""

    @pytest.mark.asyncio
    async def test_continue_chat_same_thread(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            create_resp = await client.post("/api/chat", json={"message": "First question"})
            assert create_resp.status_code == 201
            thread_id = create_resp.json()["thread_id"]

            # Resume the thread first (approve the plan)
            async with client.stream("POST", f"/api/chat/{thread_id}/resume",
                           json={"human_feedback": ""}) as stream:
                async for line in stream.aiter_lines():
                    if line.startswith("data: "):
                        event = json.loads(line[6:])
                        if event.get("type") == "done":
                            break

            continue_resp = await client.post(f"/api/chat/{thread_id}", json={"message": "Follow up"})
            assert continue_resp.status_code == 200
            data = continue_resp.json()
            assert data["thread_id"] == thread_id

    @pytest.mark.asyncio
    async def test_continue_chat_other_user_thread_404(self, test_app, test_pool):
        async with test_pool.connection() as conn:
            await conn.execute(
                "INSERT INTO users (id, email) VALUES (%s, %s)",
                ("11111111-1111-1111-1111-111111111111", "other@test.com")
            )
            thread_id = uuid.uuid4()
            await conn.execute(
                "INSERT INTO threads (thread_id, user_id, title) VALUES (%s, %s, %s)",
                (str(thread_id), "11111111-1111-1111-1111-111111111111", "Other's thread")
            )

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post(f"/api/chat/{thread_id}", json={"message": "Hack attempt"})
            assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_get_threads_returns_user_threads(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            # First chat
            create_resp1 = await client.post("/api/chat", json={"message": "Thread 1"})
            assert create_resp1.status_code == 201
            thread_id1 = create_resp1.json()["thread_id"]
            
            # Resume first thread
            async with client.stream("POST", f"/api/chat/{thread_id1}/resume",
                           json={"human_feedback": ""}) as stream:
                async for line in stream.aiter_lines():
                    if line.startswith("data: "):
                        event = json.loads(line[6:])
                        if event.get("type") == "done":
                            break

            # Second chat
            create_resp2 = await client.post("/api/chat", json={"message": "Thread 2"})
            assert create_resp2.status_code == 201
            thread_id2 = create_resp2.json()["thread_id"]
            
            # Resume second thread
            async with client.stream("POST", f"/api/chat/{thread_id2}/resume",
                           json={"human_feedback": ""}) as stream:
                async for line in stream.aiter_lines():
                    if line.startswith("data: "):
                        event = json.loads(line[6:])
                        if event.get("type") == "done":
                            break

            resp = await client.get("/api/chat/threads")
            assert resp.status_code == 200
            threads = resp.json()
            assert len(threads) == 2
            assert all("thread_id" in t and "title" in t and "created_at" in t for t in threads)

    @pytest.mark.asyncio
    async def test_get_chat_returns_status_and_messages(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            create_resp = await client.post("/api/chat", json={"message": "Test question"})
            thread_id = create_resp.json()["thread_id"]

            resp = await client.get(f"/api/chat/{thread_id}")
            assert resp.status_code == 200
            data = resp.json()
            assert data["thread_id"] == thread_id
            assert data["status"] == "awaiting_review"
            assert "question" in data
            assert "tasks" in data
            assert "messages" in data

    @pytest.mark.asyncio
    async def test_get_chat_other_user_404(self, test_app, test_pool):
        async with test_pool.connection() as conn:
            await conn.execute(
                "INSERT INTO users (id, email) VALUES (%s, %s)",
                ("22222222-2222-2222-2222-222222222222", "other2@test.com")
            )
            thread_id = uuid.uuid4()
            await conn.execute(
                "INSERT INTO threads (thread_id, user_id, title) VALUES (%s, %s, %s)",
                (str(thread_id), "22222222-2222-2222-2222-222222222222", "Other's thread")
            )

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.get(f"/api/chat/{thread_id}")
            assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_continue_chat_awaiting_review_returns_409(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            create_resp = await client.post("/api/chat", json={"message": "Question"})
            thread_id = create_resp.json()["thread_id"]

            resp = await client.post(f"/api/chat/{thread_id}", json={"message": "Another question"})
            assert resp.status_code == 409
            assert "awaiting review" in resp.json()["detail"].lower()

    @pytest.mark.asyncio
    async def test_resume_sse_streaming_approve_plan(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            create_resp = await client.post("/api/chat", json={"message": "Explain transformers"})
            thread_id = create_resp.json()["thread_id"]

            events = []
            async with client.stream("POST", f"/api/chat/{thread_id}/resume",
                           json={"human_feedback": ""}) as stream:
                async for line in stream.aiter_lines():
                    if line.startswith("data: "):
                        event = json.loads(line[6:])
                        events.append(event)
                        if event.get("type") == "done":
                            break

            event_types = [e["type"] for e in events]
            assert "status" in event_types, f"Expected 'status' in {event_types}"
            assert "token" in event_types, f"Expected 'token' in {event_types}"
            assert event_types[-1] == "done"

    @pytest.mark.asyncio
    async def test_resume_with_feedback_replans(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            create_resp = await client.post("/api/chat", json={"message": "Original question"})
            thread_id = create_resp.json()["thread_id"]

            events = []
            async with client.stream("POST", f"/api/chat/{thread_id}/resume",
                           json={"human_feedback": "Focus only on recent papers"}) as stream:
                async for line in stream.aiter_lines():
                    if line.startswith("data: "):
                        event = json.loads(line[6:])
                        events.append(event)
                        if event.get("type") in ("done", "needs_review"):
                            break

            event_types = [e["type"] for e in events]
            assert "needs_review" in event_types or "done" in event_types

    @pytest.mark.asyncio
    async def test_resume_nonexistent_thread_404(self, test_app):
        fake_thread_id = uuid.uuid4()

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            async with client.stream("POST", f"/api/chat/{fake_thread_id}/resume",
                           json={"human_feedback": ""}) as stream:
                assert stream.status_code == 404

    @pytest.mark.asyncio
    async def test_resume_rate_limit_event(self, test_app, monkeypatch):
        import server.chat.router as router_module

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            create_resp = await client.post("/api/chat", json={"message": "Test"})
            thread_id = create_resp.json()["thread_id"]

            async def mock_stream_resume(graph, config):
                yield 'data: {"type": "rate_limited", "node": "synthesize_answer", "wait_seconds": 60}\n\n'
                yield 'data: {"type": "done"}\n\n'

            monkeypatch.setattr(router_module, "_stream_resume", mock_stream_resume)

            events = []
            async with client.stream("POST", f"/api/chat/{thread_id}/resume",
                           json={"human_feedback": ""}) as stream:
                async for line in stream.aiter_lines():
                    if line.startswith("data: "):
                        event = json.loads(line[6:])
                        events.append(event)
                        if event.get("type") == "done":
                            break

            event_types = [e["type"] for e in events]
            assert "rate_limited" in event_types
            rate_limit_event = next(e for e in events if e["type"] == "rate_limited")
            assert rate_limit_event["node"] == "synthesize_answer"
            assert rate_limit_event["wait_seconds"] == 60