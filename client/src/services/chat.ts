import { apiFetch } from "./client";
import type { ChatResponse, ChatStatusResponse, Task, ThreadSummary } from "../types";

// Matches the _sse({...}) events emitted by server/chat/router.py::resume
export type ResumeEvent =
    | { type: "token"; content: string }
    | { type: "status"; node: string; namespace: string | null; status: string }
    | { type: "needs_review"; question: string; tasks: Task[] }
    | { type: "rate_limited"; node: string; wait_seconds: number | null }
    | { type: "error"; message: string }
    | { type: "done" };

const baseUrl = "/api/chat"

const createChat = async (message: string, planModel?: string): Promise<ChatResponse> => {
    const res = await apiFetch(`${baseUrl}`, {
        method: "POST",
        body: JSON.stringify({ message, plan_model: planModel ?? null }),
    });

    return res.json();
}

const continueChat = async (threadId: string, message: string, planModel?: string): Promise<ChatResponse> => {
    const res = await apiFetch(`${baseUrl}/${threadId}`, {
        method: "POST",
        body: JSON.stringify({ message, plan_model: planModel ?? null }),
    });
    return res.json();
}

const getAllThreads = async (): Promise<ThreadSummary[]> => {
    const res = await apiFetch(`${baseUrl}/threads`);
    return res.json();
}

const getThread = async (threadId: string): Promise<ChatStatusResponse> => {
    const res = await apiFetch(`${baseUrl}/${threadId}`);
    return res.json();
}


const resumeChat = async (
    threadId: string,
    humanFeedback: string,
    onEvent: (event: ResumeEvent) => void,
    signal?: AbortSignal,
): Promise<void> => {
    const res = await apiFetch(`${baseUrl}/${threadId}/resume`, {
        method: "POST",
        body: JSON.stringify({ human_feedback: humanFeedback }),
        signal,
    });

    if (!res.body) throw new Error("Empty response stream")

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
            const line = chunk.trim();
            if (!line.startsWith("data:")) continue;

            try {
                onEvent(JSON.parse(line.slice("data:".length).trim()) as ResumeEvent);
            } catch {
                // skip malformed chunks instead of breaking the whole stream
            }
        }
    }
}

export {
    createChat, continueChat, getAllThreads,
    getThread, resumeChat
}
