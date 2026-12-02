from langgraph.graph import END, START, StateGraph
from langgraph.types import Send

from agent.papers.loader import is_pdf_accessible, load_pdf
from agent.papers.store import index_paper, is_created, retrieve
from agent.state import PaperSearchState, PaperState
from agent.tools.academic_search import search_papers


def search_papers_node(state: PaperSearchState):
    paper_query = state.get("paper_query")
    if not paper_query:
        return {"papers": []}

    papers = search_papers(title=paper_query.title, author=paper_query.author)
    return {"papers": papers}


def _format_docs(docs) -> str:
    return "\n\n---\n\n".join(
        f'<Document source="{doc.metadata.get("source", "")}" '
        f'section="{doc.metadata.get("headings", "")}" '
        f'page="{doc.metadata.get("page_no", "")}"/>\n'
        f"{doc.page_content}\n</Document>"
        for doc in docs
    )


def process_paper(state: PaperState):
    paper_id, title, pdf_url, question = (
        state["paper_id"], state["title"], state["pdf_url"], state["question"]
    )

    if not is_created(paper_id):
        if not is_pdf_accessible(pdf_url):
            return {"context": []}

        docs = load_pdf(pdf_url)
        if not docs:
            return {"context": []}

        index_paper(paper_id, title, docs)

    retrieved_docs = retrieve(paper_id, question)
    if not retrieved_docs:
        return {"context": []}

    return {"context": [_format_docs(retrieved_docs)]}


def fanout_papers(state: PaperSearchState):
    question = state["question"]
    return [
        Send("process_paper", {**paper, "question": question})
        for paper in state["papers"]
    ]


def paper_search_graph():
    builder = StateGraph(PaperSearchState)
    builder.add_node("search_papers", search_papers_node)
    builder.add_node("process_paper", process_paper)

    builder.add_edge(START, "search_papers")
    builder.add_conditional_edges("search_papers", fanout_papers, ["process_paper"])
    builder.add_edge("process_paper", END)

    return builder.compile()
