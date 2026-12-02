from langgraph.graph import StateGraph, END, START
from langgraph.types import Send
from langchain_core.messages import SystemMessage, HumanMessage, AIMessage
from langchain_core.runnables import RunnableConfig

from agent.state import ResearchState, Plan
from agent.graphs.search import search_graph
from agent.prompts import PLAN_INSTRUCTION, RAG_INSTRUCTION, SUMMARY_INSTRUCTION
from agent.llms import get_llm
from agent.rate_limit import with_rate_limit_handling


@with_rate_limit_handling
def create_plan(state: ResearchState, config: RunnableConfig):
    summary = state.get('summary', '')
    human_feedback = state.get('human_feedback', '')

    plan_model = config.get("configurable", {}).get("plan_model")
    llm = get_llm(plan_model, temperature=0)
    structured_llm = llm.with_structured_output(Plan)
    system_message = PLAN_INSTRUCTION.format(summary=summary, human_feedback=human_feedback)

    plan = structured_llm.invoke([SystemMessage(content=system_message)] + state["messages"])

    return {
        "question": plan.question, 
        "language": plan.language,
        "tasks": plan.tasks, 
        "context": None
    }

def human_feedback(state: ResearchState):
    pass

def route_research(state: ResearchState):
    human_feedback = state.get('human_feedback')
    if human_feedback:
        return 'create_plan'
    
    return [
            Send("search", {
                "team": task.team, 
                "web_query": task.web_query, 
                "paper_query": task.paper_query,
                "question": state["question"]
            })
        for task in state['tasks']
    ]

@with_rate_limit_handling
def synthesize_answer(state: ResearchState, config: RunnableConfig):
    question = state['question']
    context = state['context']
    language = state.get('language', 'English')

    synthesize_model = config.get("configurable", {}).get("synthesize_model")
    llm = get_llm(synthesize_model, temperature=0)

    system_message = RAG_INSTRUCTION.format(question=question, context=context, language=language)

    answer = llm.invoke([SystemMessage(content=system_message)]+[HumanMessage(content="Answer the question based on the context above.")])

    return {"messages": [AIMessage(content=answer.content)]}


@with_rate_limit_handling
def summarize_conversation(state: ResearchState, config: RunnableConfig):
    summary = state.get("summary", "")
    summary_message = SUMMARY_INSTRUCTION.format(summary=summary)
    
    summarize_model = config.get("configurable", {}).get("summarize_model")
    llm = get_llm(summarize_model, temperature=0.3)
    answer = llm.invoke(state["messages"] + [HumanMessage(content=summary_message)])

    return {"summary": answer.content}

def should_summarize(state: ResearchState):
    messages = state["messages"]

    if len(messages) > 6:
        return "summarize_conversation"

    return END

# Build graph

def research_graph(checkpointer=None):
    builder = StateGraph(ResearchState)
    builder.add_node("create_plan", create_plan)
    builder.add_node("human_feedback", human_feedback)
    builder.add_node("search", search_graph())
    builder.add_node("synthesize_answer", synthesize_answer)
    builder.add_node("summarize_conversation", summarize_conversation)

    builder.add_edge(START, "create_plan")
    builder.add_edge("create_plan", "human_feedback")
    builder.add_conditional_edges("human_feedback", route_research, ["create_plan","search"])
    builder.add_edge("search", "synthesize_answer")
    builder.add_conditional_edges("synthesize_answer", should_summarize, ["summarize_conversation", END])
    builder.add_edge("summarize_conversation", END)

    return builder.compile(
        checkpointer=checkpointer,
        interrupt_before=['human_feedback']
    )
