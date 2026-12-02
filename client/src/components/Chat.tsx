import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Accordion, AccordionDetails, AccordionSummary, Alert, Paper, Typography } from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import Composer from "./Composer";
import Markdown from "./Markdown";
import PlanCard from "./PlanCard";
import { createChat, continueChat, resumeChat, getThread, type ResumeEvent } from "../services/chat";
import { useThreadActions } from "../store/useThreadStore";
import type { ChatStatusResponse, Task, Turn } from "../types";
import styles from "./Chat.module.css";

const now = () => new Date().toLocaleTimeString([], { hour12: false });

const newTurn = (user: string): Turn => ({
    id: crypto.randomUUID(),
    user,
    answer: "",
    status: [],
    phase: "planning",
});

const doneTurn = (user: string, answer: string): Turn => ({ ...newTurn(user), answer, phase: "done" });

// Rebuild the turn list from the server-side message history
const buildTurns = (res: ChatStatusResponse): Turn[] => {
    const turns: Turn[] = [];
    let pending: string | null = null;

    for (const m of res.messages) {
        if (m.role === "user") {
            if (pending !== null) turns.push(doneTurn(pending, ""));
            pending = m.content;
        } else if (pending !== null) {
            turns.push(doneTurn(pending, m.content));
            pending = null;
        }
    }

    if (pending !== null) {
        if (res.status === "awaiting_review") {
            turns.push({
                ...newTurn(pending),
                phase: "awaiting_review",
                plan: { question: res.question ?? "", tasks: (res.tasks ?? []) as Task[] },
            });
        } else {
            turns.push(doneTurn(pending, ""));
        }
    }
    return turns;
};

const Chat = () => {
    const { threadId: routeThreadId } = useParams();
    const navigate = useNavigate();
    const { fetchThreads } = useThreadActions();

    const [turns, setTurns] = useState<Turn[]>([]);
    const [input, setInput] = useState("");
    const [feedback, setFeedback] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [loadingThread, setLoadingThread] = useState(false);

    const threadIdRef = useRef<string | null>(null);
    const epochRef = useRef(0); // bumps whenever the user switches thread, stale async results are dropped
    const bottomRef = useRef<HTMLDivElement>(null);

    const last = turns[turns.length - 1];
    const busy = last?.phase === "planning" || last?.phase === "running";
    const awaitingReview = last?.phase === "awaiting_review";
    const isEmpty = turns.length === 0 && !loadingThread && !error;

    const patchLast = (fn: (t: Turn) => Turn) =>
        setTurns((prev) => prev.map((t, i) => (i === prev.length - 1 ? fn(t) : t)));

    // Sync with the URL: New chat (/) or an existing thread (/chat/:id).
    // A thread created in this component already has threadIdRef set, so it is not reloaded.
    useEffect(() => {
        if ((routeThreadId ?? null) === threadIdRef.current) return;

        const epoch = ++epochRef.current;
        threadIdRef.current = routeThreadId ?? null;
        setTurns([]);
        setInput("");
        setFeedback("");
        setError(null);

        if (!routeThreadId) {
            setLoadingThread(false);
            return;
        }

        setLoadingThread(true);
        getThread(routeThreadId)
            .then((res) => {
                if (epoch === epochRef.current) setTurns(buildTurns(res));
            })
            .catch((err) => {
                if (epoch === epochRef.current) setError(err instanceof Error ? err.message : "Failed to load chat");
            })
            .finally(() => {
                if (epoch === epochRef.current) setLoadingThread(false);
            });
    }, [routeThreadId]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ block: "end" });
    }, [turns, error]);

    const handleSend = async () => {
        const text = input.trim();
        if (!text || busy || awaitingReview) return;

        const epoch = epochRef.current;
        setInput("");
        setError(null);
        setFeedback("");
        setTurns((prev) => [...prev, newTurn(text)]);

        try {
            const existing = threadIdRef.current;
            const res = existing ? await continueChat(existing, text) : await createChat(text);
            if (epoch !== epochRef.current) return;

            if (!existing) {
                threadIdRef.current = res.thread_id;
                navigate(`/chat/${res.thread_id}`, { replace: true });
                fetchThreads(); // new thread shows up in the sidebar
            }
            patchLast((t) => ({
                ...t,
                phase: "awaiting_review",
                plan: { question: res.question, tasks: res.tasks },
            }));
        } catch (err) {
            if (epoch !== epochRef.current) return;
            patchLast((t) => ({ ...t, phase: "error" }));
            setError(err instanceof Error ? err.message : "Something went wrong");
        }
    };

    const handleApprove = async () => {
        const id = threadIdRef.current;
        if (!id || !awaitingReview) return;

        const epoch = epochRef.current;
        const fb = feedback;
        setError(null);
        setFeedback("");
        patchLast((t) => ({ ...t, phase: "running", answer: "" }));

        const onEvent = (event: ResumeEvent) => {
            if (epoch !== epochRef.current) return;

            switch (event.type) {
                case "token":
                    patchLast((t) => ({ ...t, answer: t.answer + event.content }));
                    break;
                case "status":
                    patchLast((t) => ({
                        ...t,
                        status: [...t.status, { time: now(), label: `${event.node}: ${event.status}` }],
                    }));
                    break;
                case "needs_review": // feedback made the planner re-plan
                    patchLast((t) => ({
                        ...t,
                        phase: "awaiting_review",
                        plan: { question: event.question, tasks: event.tasks },
                    }));
                    break;
                case "rate_limited":
                    patchLast((t) => ({ ...t, phase: "error" }));
                    setError(`Daily rate limit reached at step '${event.node}', please try again later`);
                    break;
                case "error":
                    patchLast((t) => ({ ...t, phase: "error" }));
                    setError(event.message);
                    break;
            }
        };

        try {
            await resumeChat(id, fb, onEvent);
            if (epoch !== epochRef.current) return;
            // Stream finished without pausing for review or failing -> this turn is done
            patchLast((t) => (t.phase === "running" ? { ...t, phase: "done" } : t));
        } catch (err) {
            if (epoch !== epochRef.current) return;
            patchLast((t) => ({ ...t, phase: "error" }));
            setError(err instanceof Error ? err.message : "Failed to continue the conversation");
        }
    };

    const composer = (
        <Composer
            value={input}
            onChange={setInput}
            onSubmit={handleSend}
            disabled={busy || awaitingReview}
            placeholder={awaitingReview ? "Review the plan above to continue" : "Ask a research question"}
        />
    );

    if (isEmpty) {
        return (
            <div className={styles.emptyWrap}>
                <div className={styles.emptyInner}>
                    <Typography variant="h4" align="center">
                        What would you like to research?
                    </Typography>
                    {composer}
                </div>
            </div>
        );
    }

    return (
        <div className={styles.layout}>
            <div className={styles.scroll}>
                <div className={styles.column}>
                    {loadingThread && <Typography color="text.secondary">Loading...</Typography>}

                    {turns.map((t) => (
                        <section key={t.id} className={styles.turn}>
                            <Paper variant="outlined" className={styles.userBubble}>
                                <Typography className={styles.userText}>{t.user}</Typography>
                            </Paper>

                            {t.phase === "planning" && (
                                <Typography color="text.secondary" className={styles.pending}>
                                    Planning...
                                </Typography>
                            )}

                            {t.phase === "awaiting_review" && t.plan && (
                                <PlanCard
                                    plan={t.plan}
                                    feedback={feedback}
                                    onFeedback={setFeedback}
                                    onApprove={handleApprove}
                                />
                            )}

                            {t.status.length > 0 && (
                                <Accordion disableGutters variant="outlined" defaultExpanded>
                                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                                        <Typography color="text.secondary" className={styles.stepsTitle}>
                                            Steps ({t.status.length})
                                        </Typography>
                                    </AccordionSummary>
                                    <AccordionDetails className={styles.stepList}>
                                        {t.status.map((s, i) => (
                                            <div key={i}>
                                                <Typography color="text.secondary" className={styles.stepTime}>
                                                    {s.time}
                                                </Typography>
                                                <Typography color="text.secondary" className={styles.stepLabel}>
                                                    {s.label}
                                                </Typography>
                                            </div>
                                        ))}
                                    </AccordionDetails>
                                </Accordion>
                            )}

                            {t.phase === "running" && !t.answer && (
                                <Typography color="text.secondary" className={styles.pending}>
                                    Researching...
                                </Typography>
                            )}

                            {t.answer && <Markdown>{t.answer}</Markdown>}
                        </section>
                    ))}

                    {error && <Alert severity="error">{error}</Alert>}
                    <div ref={bottomRef} />
                </div>
            </div>

            <div className={styles.dock}>
                <div className={styles.dockInner}>{composer}</div>
            </div>
        </div>
    );
};

export default Chat
