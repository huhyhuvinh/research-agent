import { create } from "zustand";
import { tokenStorage } from "../services/client";
import * as authService from "../services/auth";

interface AuthActions {
    login: (email: string, password: string) => Promise<void>
    register: (email: string, password: string) => Promise<void>
    logout: () => void
    setTokensFromOAuth: (access: string, refresh: string) => void
}

interface AuthState {
    isAuthenticated: boolean
    actions: AuthActions
}

const useAuthStore = create<AuthState>((set) => ({
    isAuthenticated: !!tokenStorage.getAccess(),
    actions: {
        login: async (email, password) => {
            await authService.login(email, password)
            set({ isAuthenticated: true })
        },

        register: async (email, password) => {
            await authService.register(email, password)
        },

        logout: () => {
            authService.logout();
            set({ isAuthenticated: false })
        },

        setTokensFromOAuth: (access, refresh) => {
            tokenStorage.setTokens(access, refresh)
            set({ isAuthenticated: true })
        },
    }
}))

export const useAuth = () => useAuthStore((state) => state.isAuthenticated)
export const useAuthActions = () => useAuthStore(state => state.actions)
