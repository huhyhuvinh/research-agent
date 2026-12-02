import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Composer from './Composer'

const PLACEHOLDER = 'Ask a research question'

// Composer is a controlled component, so tests need a parent that owns the value.
const renderComposer = ({
    initial = '',
    disabled,
    onSubmit = vi.fn(),
}: { initial?: string; disabled?: boolean; onSubmit?: () => void } = {}) => {
    const Harness = () => {
        const [value, setValue] = useState(initial)
        return (
            <Composer
                value={value}
                onChange={setValue}
                onSubmit={onSubmit}
                disabled={disabled}
                placeholder={PLACEHOLDER}
            />
        )
    }
    render(<Harness />)
    return { onSubmit, user: userEvent.setup() }
}

const textbox = () => screen.getByPlaceholderText(PLACEHOLDER)
const sendButton = () => screen.getByRole('button', { name: 'Send' })

describe('Composer', () => {
    it('renders the placeholder and focuses the input', () => {
        renderComposer()

        expect(textbox()).toBeInTheDocument()
        expect(textbox()).toHaveFocus()
    })

    it('shows what the user types', async () => {
        const { user } = renderComposer()

        await user.type(textbox(), 'hello world')

        expect(textbox()).toHaveValue('hello world')
    })

    describe('send button', () => {
        it('is disabled when the input is empty', () => {
            renderComposer()

            expect(sendButton()).toBeDisabled()
        })

        it('is disabled when the input is only whitespace', () => {
            renderComposer({ initial: '   ' })

            expect(sendButton()).toBeDisabled()
        })

        it('is enabled when there is text', () => {
            renderComposer({ initial: 'hello' })

            expect(sendButton()).toBeEnabled()
        })

        it('calls onSubmit once when clicked', async () => {
            const { user, onSubmit } = renderComposer({ initial: 'hello' })

            await user.click(sendButton())

            expect(onSubmit).toHaveBeenCalledTimes(1)
        })
    })

    describe('keyboard', () => {
        it('submits on Enter without inserting a newline', async () => {
            const { user, onSubmit } = renderComposer({ initial: 'hello' })

            await user.type(textbox(), '{Enter}')

            expect(onSubmit).toHaveBeenCalledTimes(1)
            expect(textbox()).toHaveValue('hello')
        })

        it('inserts a newline on Shift+Enter instead of submitting', async () => {
            const { user, onSubmit } = renderComposer({ initial: 'hello' })

            await user.type(textbox(), '{Shift>}{Enter}{/Shift}')

            expect(onSubmit).not.toHaveBeenCalled()
            expect(textbox()).toHaveValue('hello\n')
        })

        it('does not submit on Enter when the input is empty', async () => {
            const { user, onSubmit } = renderComposer()

            await user.type(textbox(), '{Enter}')

            expect(onSubmit).not.toHaveBeenCalled()
        })

        it('does not submit on Enter while an IME is composing (Telex/Unikey)', () => {
            const { onSubmit } = renderComposer({ initial: 'xin chào' })

            fireEvent.keyDown(textbox(), { key: 'Enter', isComposing: true })

            expect(onSubmit).not.toHaveBeenCalled()
        })
    })

    describe('disabled', () => {
        it('disables both the input and the send button, even when there is text', () => {
            renderComposer({ initial: 'hello', disabled: true })

            expect(textbox()).toBeDisabled()
            expect(sendButton()).toBeDisabled()
        })
    })
})
