import { apiFetch, tokenStorage } from "./client";
import type { TokenPair, User } from "../types";

const baseUrl = '/api/auth'

const register = async (email: string, password: string): Promise<User> => {
    const res = await apiFetch(`${baseUrl}/register`, {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ email, password }),
    });

    return res.json();
}

const login = async (email: string, password: string): Promise<TokenPair> => {
    // Backend's OAuth2PasswordRequestForm requires form-urlencoded, not JSON
    const body = new URLSearchParams();
    body.set("username", email);
    body.set("password", password);

    const res = await apiFetch(`${baseUrl}/login`, {
        method: "POST",
        skipAuth: true,
        body,
    });

    const data: TokenPair = await res.json();
    tokenStorage.setTokens(data.access_token, data.refresh_token);
    return data;
}

const logout = (): void => {
    tokenStorage.clear();
}

const oauthLoginUrl = (provider: "google" | "github"): string => {
    return `${baseUrl}/${provider}/login`;
}

export { register, login, logout, oauthLoginUrl }
