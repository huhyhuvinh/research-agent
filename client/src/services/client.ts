const ACCESS_KEY = "access_token";
const REFRESH_KEY = "refresh_token";

export const tokenStorage = {
    getAccess: (): string | null => localStorage.getItem(ACCESS_KEY),
    getRefresh: (): string | null => localStorage.getItem(REFRESH_KEY),
    setTokens: (access: string, refresh: string): void => {
        localStorage.setItem(ACCESS_KEY, access);
        localStorage.setItem(REFRESH_KEY, refresh);
    },
    clear: (): void => {
        localStorage.removeItem(ACCESS_KEY);
        localStorage.removeItem(REFRESH_KEY);
    },
};

// authStore registers this so client.ts can log the user out without importing the store
let authFailureHandler: (() => void) | null = null;

const setAuthFailureHandler = (fn: () => void): void => {
    authFailureHandler = fn;
}

// Backend returns { "detail": "<string>" } for errors that go through FastAPI.
// Anything else (HTML from a proxy, empty body) falls back to the status code.
const readError = async (res: Response): Promise<Error> => {
    const body = await res.json().catch(() => null);
    const message = typeof body?.detail === "string" ? body.detail : `Request failed (${res.status})`;
    return new Error(message);
}

// Multiple concurrent 401s should only trigger one /auth/refresh call
let refreshPromise: Promise<string | null> | null = null;

const refreshAccessToken = async (): Promise<string | null> => {
    const refresh = tokenStorage.getRefresh();
    if (!refresh) return null;

    try {
        // Plain fetch on purpose: going through apiFetch would loop on 401
        const res = await fetch('/api/auth/refresh', {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refresh_token: refresh }),
        });

        if (!res.ok) {
            tokenStorage.clear();
            return null;
        }

        const data: { access_token: string; refresh_token: string } = await res.json();
        tokenStorage.setTokens(data.access_token, data.refresh_token);
        return data.access_token;
    } catch {
        // Network error: keep the tokens, the user may just be offline
        return null;
    }
}

interface ApiFetchOptions extends Omit<RequestInit, "headers"> {
    headers?: Record<string, string>;
    /** Skip the Authorization header and the 401 refresh logic (register/login) */
    skipAuth?: boolean;
}

/** Returns the Response only when it is ok, otherwise throws an Error whose message comes from the backend's `detail`. */
const apiFetch = async (path: string, options: ApiFetchOptions = {}): Promise<Response> => {
    const { skipAuth, headers, ...rest } = options;
    const isFormBody = rest.body instanceof URLSearchParams;

    const send = async (token: string | null): Promise<Response> => {
        try {
            return await fetch(`${path}`, {
                ...rest,
                headers: {
                    ...(rest.body && !isFormBody ? { "Content-Type": "application/json" } : {}),
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...headers,
                },
            });
        } catch (err) {
            // Cancelled requests keep their original error so callers can detect them
            if (err instanceof DOMException && err.name === "AbortError") throw err;
            throw new Error("Cannot reach the server. Please try again.");
        }
    };

    let res = await send(skipAuth ? null : tokenStorage.getAccess());

    if (res.status === 401 && !skipAuth) {
        refreshPromise ??= refreshAccessToken().finally(() => {
            refreshPromise = null;
        });
        const token = await refreshPromise;

        if (token) {
            res = await send(token);
        } else if (!tokenStorage.getAccess()) {
            // Refresh failed and tokens were cleared -> session is over
            authFailureHandler?.();
        }
    }

    if (!res.ok) throw await readError(res);
    return res;
}


export { setAuthFailureHandler, apiFetch };
