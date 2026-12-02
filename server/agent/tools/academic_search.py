import logging
import os

import requests
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

OPENALEX_URL = "https://api.openalex.org/works"
REQUEST_TIMEOUT = 15


def search_papers(
    title: str | None = None,
    author: str | None = None,
    limit: int = 2,
) -> list[dict]:
    """Search academic papers that have an open-access PDF.

    Returns a list of {"paper_id": str, "title": str, "pdf_url": str}.
    Returns [] when nothing is found or the provider fails.
    """
    if not title and not author:
        return []

    try:
        papers = _search_openalex(title, author, limit)
    except requests.RequestException as e:
        logger.warning("OpenAlex search failed: %s", e)
        return []

    return papers[:limit]


def _search_openalex(title: str | None, author: str | None, limit: int) -> list[dict]:
    # Over-fetch: works without an open-access PDF are dropped below.
    params: dict = {"per_page": limit * 3}
    if title:
        params["search"] = title
    if author:
        params["filter"] = f"raw_author_name.search:{author}"

    api_key = os.getenv("OPENALEX_API_KEY")
    if api_key:
        params["api_key"] = api_key

    response = requests.get(OPENALEX_URL, params=params, timeout=REQUEST_TIMEOUT)
    response.raise_for_status()

    papers: list[dict] = []
    for work in response.json().get("results", []):
        pdf_url = (work.get("best_oa_location") or {}).get("pdf_url")
        openalex_id = work.get("id")
        if not pdf_url or not openalex_id:
            continue

        papers.append({
            "paper_id": f"openalex:{openalex_id.rsplit('/', 1)[-1]}",
            "title": work.get("title") or "",
            "pdf_url": pdf_url,
        })

    return papers
