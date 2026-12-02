import logging

from dotenv import load_dotenv
from langchain_tavily import TavilySearch

load_dotenv()

logger = logging.getLogger(__name__)


def search_web(query: str | None, max_results: int = 3) -> list[dict]:
    """Search the web.

    Returns a list of {"url": str, "content": str}.
    Returns [] when the query is empty, nothing is found, or the provider fails.
    """
    if not query:
        return []

    try:
        data = TavilySearch(max_results=max_results).invoke({"query": query})
    except Exception as e:
        logger.warning("Web search failed for %r: %s", query, e)
        return []

    raw_results = data.get("results", []) if isinstance(data, dict) else data
    if not isinstance(raw_results, list):
        logger.warning("Unexpected web search response for %r: %r", query, data)
        return []

    return [
        {"url": item["url"], "content": item.get("content", "")}
        for item in raw_results
        if isinstance(item, dict) and item.get("url")
    ]
