import json
import logging
import math
import uuid
from typing import AsyncIterator
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from langchain_core.messages import AIMessage, HumanMessage

from agent.rate_limit import DailyRateLimitError
from chat.schemas import (
    ChatMessage,
    ChatRequest,
    ChatResponse,
    ChatStatusResponse,
    ResumeRequest,
    ThreadSummary,
)
from utils.deps import get_current_user, get_graph, get_pool

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/chat", tags=["chat"])


def _sse(data: dict) -> str:
    """Format an event according to SSE (Server-Sent Events)."""
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


def _make_title(message: str, max_len: int = 60) -> str:
    title = " ".join(message.strip().split())
    if len(title) > max_len:
        title = title[: max_len - 1].rstrip() + "..."
    return title or "Untitled"


def _serialize_messages(messages: list) -> list[ChatMessage]:
    result: list[ChatMessage] = []

    for m in messages:
        if isinstance(m, HumanMessage) and m.content:
            result.append(ChatMessage(role="user", content=m.content))
        elif isinstance(m, AIMessage) and m.content:
            result.append(ChatMessage(role="assistant", content=m.content))
    return result


def _rate_limit_error(e: DailyRateLimitError) -> HTTPException:
    headers = {"Retry-After": str(math.ceil(e.wait_seconds))} if e.wait_seconds else None
    return HTTPException(
        status_code=429,
        detail="Daily rate limit reached for the selected model",
        headers=headers,
    )


async def _assert_owns_thread(pool, thread_id: UUID, user_id: UUID):
    async with pool.connection() as conn:
        cur = await conn.execute(
            "SELECT 1 FROM threads WHERE thread_id = %s AND user_id = %s",
            (thread_id, user_id),
        )
        row = await cur.fetchone()

    if not row:
        raise HTTPException(status_code=404, detail="Thread not found")


async def _register_thread(pool, thread_id: UUID, user_id: UUID, title: str):
    async with pool.connection() as conn:
        await conn.execute(
            "INSERT INTO threads (thread_id, user_id, title) VALUES (%s, %s, %s)",
            (thread_id, user_id, title),
        )


async def _run_chat(thread_id: UUID, body: ChatRequest, graph) -> ChatResponse:
    config = {
        "configurable": {
            "thread_id": str(thread_id),
            "plan_model": body.plan_model,
        }
    }

    try:
        result = await graph.ainvoke({
            "messages": [HumanMessage(content=body.message)]
        }, config=config)
    except DailyRateLimitError as e:
        raise _rate_limit_error(e) from e

    return ChatResponse(
        thread_id=thread_id,
        question=result["question"],
        tasks=result["tasks"],
    )


async def _stream_resume(graph, config: dict) -> AsyncIterator[str]:
    answer_so_far = ""
    try:
        async for namespace, mode, chunk in graph.astream(
            None,
            config,
            stream_mode=["updates", "messages"],
            subgraphs=True,
        ):
            if mode == "messages":
                msg_chunk, metadata = chunk
                if (
                    metadata.get("langgraph_node") == "synthesize_answer"
                    and msg_chunk.content
                ):
                    content = msg_chunk.content

                    if content == answer_so_far:
                        continue

                    answer_so_far += content
                    yield _sse({"type": "token", "content": content})

            elif mode == "updates":
                for node_name in chunk:
                    yield _sse({
                        "type": "status",
                        "node": node_name,
                        "namespace": "/".join(namespace) if namespace else None,
                        "status": "done",
                    })

        # Once the chunks are exhausted, check where the graph is paused.
        final_snapshot = await graph.aget_state(config)

        if final_snapshot.next and "human_feedback" in final_snapshot.next:
            values = final_snapshot.values
            yield _sse({
                "type": "needs_review",
                "question": values.get("question"),
                "tasks": [t.model_dump() for t in values.get("tasks", [])],
            })

        yield _sse({"type": "done"})

    except DailyRateLimitError as e:
        yield _sse({
            "type": "rate_limited",
            "node": e.node,
            "wait_seconds": e.wait_seconds,
        })

    except Exception:
        logger.exception("Streaming failed for thread %s", config["configurable"]["thread_id"])
        yield _sse({"type": "error", "message": "Something went wrong"})


@router.post("", response_model=ChatResponse, status_code=201)
async def new_chat(
    body: ChatRequest,
    graph=Depends(get_graph),
    pool=Depends(get_pool),
    user=Depends(get_current_user)
):
    """
    Starts a conversation.
    """
    thread_id = uuid.uuid4()
    # Register only after the graph succeeds, so a failed run leaves no empty thread behind.
    response = await _run_chat(thread_id, body, graph)
    await _register_thread(pool, thread_id, user["id"], _make_title(body.message))

    return response


@router.get("/threads", response_model=list[ThreadSummary])
async def get_threads(pool=Depends(get_pool), user=Depends(get_current_user)):
    async with pool.connection() as conn:
        cur = await conn.execute(
            "SELECT thread_id, title, created_at FROM threads WHERE user_id = %s ORDER BY created_at DESC",
            (user["id"],),
        )
        rows = await cur.fetchall()

    return [
        ThreadSummary(thread_id=row["thread_id"], title=row["title"], created_at=row["created_at"])
        for row in rows
    ]


@router.post("/{thread_id}", response_model=ChatResponse)
async def continue_chat(
    thread_id: UUID,
    body: ChatRequest,
    graph=Depends(get_graph),
    pool=Depends(get_pool),
    user=Depends(get_current_user)
):
    await _assert_owns_thread(pool, thread_id, user["id"])

    snapshot = await graph.aget_state({"configurable": {"thread_id": str(thread_id)}})
    if snapshot.next:
        raise HTTPException(status_code=409, detail="Thread is awaiting review or still running")

    return await _run_chat(thread_id, body, graph)


@router.get("/{thread_id}", response_model=ChatStatusResponse)
async def get_chat(
    thread_id: UUID,
    graph=Depends(get_graph),
    pool=Depends(get_pool),
    user=Depends(get_current_user)
):
    """
    Get the current status of a thread.
    """
    await _assert_owns_thread(pool, thread_id, user["id"])

    config = {
        "configurable": {
            "thread_id": str(thread_id),
        }
    }

    snapshot = await graph.aget_state(config)
    if not snapshot.values:
        raise HTTPException(
            status_code=404,
            detail="Thread not found",
        )

    messages = snapshot.values.get("messages", [])

    if snapshot.next and "human_feedback" in snapshot.next:
        return ChatStatusResponse(
            thread_id=thread_id,
            status="awaiting_review",
            question=snapshot.values.get("question"),
            tasks=snapshot.values.get("tasks", []),
            messages=_serialize_messages(messages)
        )

    answer = next(
        (m.content for m in reversed(messages) if isinstance(m, AIMessage)),
        None,
    )

    return ChatStatusResponse(
        thread_id=thread_id,
        status="completed",
        answer=answer,
        messages=_serialize_messages(messages)
    )


@router.post("/{thread_id}/resume")
async def resume(
    thread_id: UUID,
    body: ResumeRequest,
    graph=Depends(get_graph),
    pool=Depends(get_pool),
    user=Depends(get_current_user)
):
    """
    Accept human_feedback for the plan awaiting review, then resumes the graph.
    """
    await _assert_owns_thread(pool, thread_id, user["id"])

    # Configurable values are not saved with the thread, so every model used by a
    # node that can run after resuming (including create_plan) is passed again here.
    config = {
        "configurable": {
            "thread_id": str(thread_id),
            "plan_model": body.plan_model,
            "synthesize_model": body.synthesize_model,
            "summarize_model": body.summarize_model,
        }
    }

    snapshot = await graph.aget_state(config)
    if not snapshot.values or "human_feedback" not in snapshot.next:
        raise HTTPException(
            status_code=400,
            detail="Thread does not exist or is not currently awaiting plan review",
        )

    await graph.aupdate_state(config, {"human_feedback": body.human_feedback or ""})

    return StreamingResponse(_stream_resume(graph, config), media_type="text/event-stream")
