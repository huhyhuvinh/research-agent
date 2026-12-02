import { http, HttpResponse } from 'msw'
import { sseEvent, sseStream } from './sse'

// Default happy-path handlers. Tests override them with `server.use(...)`
// when they need to inspect a request or simulate a failure.
export const handlers = [
    // ---- Chat ----
    http.post('/api/chat', async ({ request }) => {
        const body = (await request.json()) as { message: string }
        return HttpResponse.json(
            {
                thread_id: 'test-thread-1',
                question: body.message,
                tasks: [{ team: 'web_search', web_query: 'test query' }],
            },
            { status: 201 },
        )
    }),

    // NOTE: must stay before '/api/chat/:threadId', otherwise "threads" is read as an id.
    http.get('/api/chat/threads', () =>
        HttpResponse.json([
            { thread_id: 'thread-1', title: 'Thread 1', created_at: '2024-01-01T00:00:00Z' },
            { thread_id: 'thread-2', title: 'Thread 2', created_at: '2024-01-02T00:00:00Z' },
        ]),
    ),

    http.post('/api/chat/:threadId/resume', () =>
        new HttpResponse(
            sseStream([
                sseEvent({ type: 'status', node: 'create_plan', namespace: null, status: 'done' }),
                sseEvent({ type: 'status', node: 'search', namespace: null, status: 'done' }),
                sseEvent({ type: 'token', content: 'Answer ' }),
                sseEvent({ type: 'token', content: 'complete.' }),
                sseEvent({ type: 'done' }),
            ]),
            { headers: { 'Content-Type': 'text/event-stream' } },
        ),
    ),

    http.post('/api/chat/:threadId', ({ params }) =>
        HttpResponse.json({
            thread_id: params.threadId,
            question: 'Follow up question',
            tasks: [{ team: 'web_search', web_query: 'follow up query' }],
        }),
    ),

    http.get('/api/chat/:threadId', ({ params }) =>
        HttpResponse.json({
            thread_id: params.threadId,
            status: 'awaiting_review',
            question: 'Test question',
            tasks: [{ team: 'web_search', web_query: 'test query' }],
            messages: [{ role: 'user', content: 'Test question' }],
        }),
    ),

    // ---- Auth ----
    http.post('/api/auth/register', async ({ request }) => {
        const body = (await request.json()) as { email: string; password: string }
        if (body.email === 'taken@example.com') {
            return HttpResponse.json({ detail: 'Email already registered' }, { status: 400 })
        }
        return HttpResponse.json({ id: 'new-user-id', email: body.email }, { status: 201 })
    }),

    // The real backend uses OAuth2PasswordRequestForm => form-urlencoded body.
    http.post('/api/auth/login', async ({ request }) => {
        const form = new URLSearchParams(await request.text())
        if (form.get('password') === 'wrong-password') {
            return HttpResponse.json({ detail: 'Incorrect email or password' }, { status: 400 })
        }
        return HttpResponse.json({
            access_token: 'test-access-token',
            refresh_token: 'test-refresh-token',
            token_type: 'bearer',
        })
    }),

    http.post('/api/auth/refresh', async ({ request }) => {
        const body = (await request.json()) as { refresh_token: string }
        if (body.refresh_token === 'invalid') {
            return HttpResponse.json({ detail: 'Invalid or expired refresh token' }, { status: 401 })
        }
        return HttpResponse.json({
            access_token: 'new-access-token',
            refresh_token: 'new-refresh-token',
        })
    }),
]
