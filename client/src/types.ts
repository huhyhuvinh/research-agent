// Matches server/chat/schemas.py

export interface ChatMessage {
    role: "user" | "assistant";
    content: string;
}

export interface ThreadSummary {
    thread_id: string;
    title: string;
    created_at: string;
}

export interface PaperQuery {
    title: string;
    author?: string | null;
}

export interface Task {
    team: "paper_search" | "web_search";
    web_query?: string | null;
    paper_query?: PaperQuery | null;
}

export interface ChatResponse {
    thread_id: string;
    question: string;
    tasks: Task[];
}

export interface ChatStatusResponse {
    thread_id: string;
    status: "awaiting_review" | "completed";
    question?: string | null;
    tasks?: Task[] | null;
    answer?: string | null;
    messages: ChatMessage[];
}

export interface Turn {
    id: string;
    user: string;
    plan?: { question: string; tasks: Task[] };
    answer: string;
    status: { time: string; label: string }[];
    phase: "planning" | "awaiting_review" | "running" | "done" | "error";
}

// Matches server/auth/schemas.py

export interface TokenPair {
    access_token: string;
    refresh_token: string;
    token_type: string;
}

export interface User {
    id: string;
    email: string;
}
