import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { server } from '../test/server'
import { tokenStorage } from './client'
import { login, logout, oauthLoginUrl, register } from './auth'

describe('register', () => {
    it('posts email and password as JSON and returns the new user', async () => {
        let body: unknown
        let contentType: string | null = null
        server.use(
            http.post('/api/auth/register', async ({ request }) => {
                contentType = request.headers.get('Content-Type')
                body = await request.json()
                return HttpResponse.json({ id: 'u1', email: 'a@b.com' }, { status: 201 })
            }),
        )

        const user = await register('a@b.com', 'password123')

        expect(user).toEqual({ id: 'u1', email: 'a@b.com' })
        expect(body).toEqual({ email: 'a@b.com', password: 'password123' })
        expect(contentType).toBe('application/json')
    })

    it('does not send an Authorization header', async () => {
        tokenStorage.setTokens('stale-access', 'stale-refresh')
        let auth: string | null = 'unset'
        server.use(
            http.post('/api/auth/register', ({ request }) => {
                auth = request.headers.get('Authorization')
                return HttpResponse.json({ id: 'u1', email: 'a@b.com' }, { status: 201 })
            }),
        )

        await register('a@b.com', 'password123')

        expect(auth).toBeNull()
    })

    it('rejects with the backend message when the email is taken', async () => {
        await expect(register('taken@example.com', 'password123')).rejects.toThrow('Email already registered')
    })
})

describe('login', () => {
    it('sends the credentials form-urlencoded, using the email as `username`', async () => {
        let contentType: string | null = null
        let form: URLSearchParams | null = null
        server.use(
            http.post('/api/auth/login', async ({ request }) => {
                contentType = request.headers.get('Content-Type')
                form = new URLSearchParams(await request.text())
                return HttpResponse.json({ access_token: 'a', refresh_token: 'r' })
            }),
        )

        await login('a@b.com', 'password123')

        expect(contentType).toContain('application/x-www-form-urlencoded')
        expect(form!.get('username')).toBe('a@b.com')
        expect(form!.get('password')).toBe('password123')
    })

    it('stores the returned tokens and returns them', async () => {
        const data = await login('a@b.com', 'password123')

        expect(data).toEqual({
            access_token: 'test-access-token',
            refresh_token: 'test-refresh-token',
            token_type: 'bearer',
        })
        expect(tokenStorage.getAccess()).toBe('test-access-token')
        expect(tokenStorage.getRefresh()).toBe('test-refresh-token')
    })

    it('rejects and stores nothing when the credentials are wrong', async () => {
        await expect(login('a@b.com', 'wrong-password')).rejects.toThrow('Incorrect email or password')

        expect(tokenStorage.getAccess()).toBeNull()
        expect(tokenStorage.getRefresh()).toBeNull()
    })
})

describe('logout', () => {
    it('removes both stored tokens', () => {
        tokenStorage.setTokens('access', 'refresh')

        logout()

        expect(tokenStorage.getAccess()).toBeNull()
        expect(tokenStorage.getRefresh()).toBeNull()
    })
})

describe('oauthLoginUrl', () => {
    it.each(['google', 'github'] as const)('builds the %s login URL', (provider) => {
        expect(oauthLoginUrl(provider)).toBe(`/api/auth/${provider}/login`)
    })
})
