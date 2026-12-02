from datetime import datetime
from typing import List, Optional, Literal
from pydantic import BaseModel
from uuid import UUID
from agent.state import Task


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: str
    plan_model: Optional[str] = None


class ChatResponse(BaseModel):
    thread_id: UUID
    question: str
    tasks: List[Task]


class ChatStatusResponse(BaseModel):
    thread_id: UUID
    status: str
    question: Optional[str] = None
    tasks: Optional[List[Task]] = None
    answer: Optional[str] = None
    messages: List[ChatMessage] = []


class ResumeRequest(BaseModel):
    human_feedback: Optional[str] = ""
    plan_model: Optional[str] = None
    synthesize_model: Optional[str] = None
    summarize_model: Optional[str] = None


class ThreadSummary(BaseModel):
    thread_id: UUID
    title: str
    created_at: datetime
