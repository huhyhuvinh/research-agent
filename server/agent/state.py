from langgraph.graph import MessagesState
from typing import Annotated, List, Literal, Optional
from pydantic import BaseModel, Field, model_validator
from typing_extensions import TypedDict

def add_or_reset(left: list, right: Optional[list]) -> list:
    if right is None:
        return []
    return left + right

class PaperQuery(BaseModel):
    title: str = Field(
        description="Exact or partial paper title to search for"
    )
    author: Optional[str] = Field(
        default=None, description="Author name of the paper"
    )

class Task(BaseModel):
    team: Literal["paper_search", "web_search"] = Field(
        description="The team that will perform the search"
    )
    web_query: Optional[str] = Field(
        default=None,
        description="Free-text query for web search, required when the team is web_search"
    )
    paper_query: Optional[PaperQuery] = Field(
        default=None,
        description="Structured query for paper search, required when the team is paper_search"
    )

    @model_validator(mode="after")
    def validate_query(self):
        if self.team == "web_search" and not self.web_query:
            raise ValueError("web_query is required for web_search")
        if self.team == "paper_search" and not self.paper_query:
            raise ValueError("paper_query is required for paper_search")
        return self
    
class Plan(BaseModel):
    question: str = Field(
        description="The user's latest message rewritten as a standalone question"
    )
    language: str = Field(
        description="The language of the user's latest message, e.g. 'English' or 'Chinese'"
    )
    tasks: List[Task] = Field(
        description="A list of queries generated for the research question"
    )

class PaperState(TypedDict):
    paper_id: str
    title: str
    pdf_url: str
    question: str
    context: Annotated[list, add_or_reset]

class PaperSearchState(TypedDict):
    paper_query: PaperQuery
    question: str
    papers: List[dict]
    context: Annotated[list, add_or_reset]

class SearchState(TypedDict):
    team: Literal["paper_search", "web_search"]
    web_query: Optional[str]
    paper_query: Optional[PaperQuery]
    question: str
    context: Annotated[list, add_or_reset]

class SearchOutput(TypedDict):
    context: Annotated[list, add_or_reset]

class ResearchState(MessagesState):
    summary: str 
    question: str
    language: str
    human_feedback: str
    tasks: List[Task]
    context: Annotated[list, add_or_reset]
