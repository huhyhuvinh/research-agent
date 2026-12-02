import pytest
from langchain_core.messages import HumanMessage


class TestResearchGraphIntegration:
    @pytest.mark.asyncio
    async def test_research_graph_creates_plan(self, test_graph):
        config = {"configurable": {"thread_id": "test-thread-1", "plan_model": "openai/gpt-oss-120b"}}
        result = await test_graph.ainvoke(
            {"messages": [HumanMessage(content="What is attention?")]},
            config=config
        )
        assert "question" in result
        assert "tasks" in result
        assert isinstance(result["tasks"], list)
        assert len(result["tasks"]) > 0

    @pytest.mark.asyncio
    async def test_research_graph_pauses_at_human_feedback(self, test_graph):
        config = {"configurable": {"thread_id": "test-thread-2", "plan_model": "openai/gpt-oss-120b"}}
        result = await test_graph.ainvoke(
            {"messages": [HumanMessage(content="Test question")]},
            config=config
        )
        # Graph should pause at human_feedback
        snapshot = await test_graph.aget_state(config)
        assert snapshot.next is not None
        assert "human_feedback" in snapshot.next

    @pytest.mark.asyncio
    async def test_research_graph_resumes_with_approval(self, test_graph):
        config = {
            "configurable": {
                "thread_id": "test-thread-3",
                "plan_model": "openai/gpt-oss-120b",
                "synthesize_model": "openai/gpt-oss-120b"
            }
        }
        # First invocation - creates plan and pauses
        await test_graph.ainvoke(
            {"messages": [HumanMessage(content="Test question")]},
            config=config
        )

        # Resume with empty feedback (approval)
        await test_graph.aupdate_state(config, {"human_feedback": ""})

        # Stream the rest
        events = []
        async for chunk in test_graph.astream(None, config, stream_mode=["updates", "messages"], subgraphs=True):
            events.append(chunk)

        # Should complete with done event
        assert len(events) > 0

    @pytest.mark.asyncio
    async def test_research_graph_resumes_with_feedback(self, test_graph):
        config = {
            "configurable": {
                "thread_id": "test-thread-4",
                "plan_model": "openai/gpt-oss-120b",
                "synthesize_model": "openai/gpt-oss-120b"
            }
        }
        await test_graph.ainvoke(
            {"messages": [HumanMessage(content="Original question")]},
            config=config
        )

        # Resume with feedback - should re-plan
        await test_graph.aupdate_state(config, {"human_feedback": "Focus on recent papers"})

        # Should go back to create_plan
        snapshot = await test_graph.aget_state(config)
        assert snapshot.next is not None
        assert "create_plan" in snapshot.next or "human_feedback" in snapshot.next

    @pytest.mark.asyncio
    async def test_research_graph_multiple_turns(self, test_graph):
        config = {
            "configurable": {
                "thread_id": "test-thread-5",
                "plan_model": "openai/gpt-oss-120b",
                "synthesize_model": "openai/gpt-oss-120b"
            }
        }
        # Turn 1
        await test_graph.ainvoke(
            {"messages": [HumanMessage(content="First question")]},
            config=config
        )
        await test_graph.aupdate_state(config, {"human_feedback": ""})
        async for _ in test_graph.astream(None, config, stream_mode=["updates", "messages"], subgraphs=True):
            pass

        # Turn 2 - continue conversation
        result = await test_graph.ainvoke(
            {"messages": [HumanMessage(content="Follow up question")]},
            config=config
        )
        assert "question" in result
        assert "tasks" in result