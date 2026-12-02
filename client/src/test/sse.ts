/** Format one server-sent event the way the backend's `_sse({...})` does. */
export const sseEvent = (event: unknown): string => `data: ${JSON.stringify(event)}\n\n`

/**
 * Build a ReadableStream that emits each chunk as its own read().
 * Strings are UTF-8 encoded; pass Uint8Array to split inside a multi-byte character.
 */
export const sseStream = (chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> => {
    const encoder = new TextEncoder()
    return new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk)
            }
            controller.close()
        },
    })
}
