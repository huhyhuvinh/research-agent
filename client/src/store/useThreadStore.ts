import { create } from "zustand";
import { getAllThreads } from "../services/chat";
import type { ThreadSummary } from "../types";

interface ThreadActions {
    fetchThreads: () => Promise<void>;
    reset: () => void;
}

interface ThreadState {
    threads: ThreadSummary[];
    loaded: boolean;
    actions: ThreadActions;
}

const useThreadStore = create<ThreadState>((set) => ({
    threads: [],
    loaded: false,
    actions: {
        fetchThreads: async () => {
            try {
                set({ threads: await getAllThreads(), loaded: true });
            } catch {
                set({ loaded: true });
            }
        },
        reset: () => set({ threads: [], loaded: false }),
    },
}));

export const useThreads = () => useThreadStore((s) => s.threads);
export const useThreadsLoaded = () => useThreadStore((s) => s.loaded);
export const useThreadActions = () => useThreadStore((s) => s.actions);
