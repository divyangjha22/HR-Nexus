from langchain_tavily import TavilySearch
from app.core.config import get_settings

settings = get_settings()
_web_search = None

def _get_tavily_client() -> TavilySearch:
    global _web_search
    if _web_search is None:
        if not settings.tavily_api_key:
            raise RuntimeError("TAVILY_API_KEY is missing")
        _web_search = TavilySearch(
            tavily_api_key=settings.tavily_api_key,
            max_results=5,
            topic="general",
            include_answer=True,
            include_raw_content=False,
        )
    return _web_search

def tavily_search_tool(query: str) -> tuple[str, list[dict]]:
    """Searches the public web via Tavily and returns (formatted_text, citations)."""
    result = _get_tavily_client().invoke({"query": query})
    lines: list[str] = []
    citations: list[dict] = []

    if isinstance(result, dict):
        if result.get("answer"):
            lines.append("Search answer: " + result["answer"])
        for item in result.get("results", []):
            title = item.get("title", "")
            url = item.get("url", "")
            content = item.get("content", "")
            lines.append(f"Title: {title}\nURL: {url}\nContent: {content}")
            citations.append({"title": title or url, "url": url, "type": "web"})
    else:
        lines.append(str(result))

    return "\n\n".join(lines), citations
