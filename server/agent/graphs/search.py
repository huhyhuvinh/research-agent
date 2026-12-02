from langgraph.graph import END, START, StateGraph

from agent.graphs.paper_search import paper_search_graph
from agent.state import SearchOutput, SearchState
from agent.tools.web_search import search_web


def web_search_node(state: SearchState):
    results = search_web(state.get("web_query"))
    if not results:
        return {"context": []}

    formatted = "\n\n---\n\n".join(
        f'<Document href="{item["url"]}"/>\n{item["content"]}\n</Document>'
        for item in results
    )
    return {"context": [formatted]}


def route_search(state: SearchState):
    return state["team"]


def search_graph():
    builder = StateGraph(SearchState, output_schema=SearchOutput)
    builder.add_node("web_search", web_search_node)
    builder.add_node("paper_search", paper_search_graph())

    builder.add_conditional_edges(START, route_search, ["web_search", "paper_search"])
    builder.add_edge("web_search", END)
    builder.add_edge("paper_search", END)

    return builder.compile()
