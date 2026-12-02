import { type FormEvent, type KeyboardEvent } from "react";
import { IconButton, InputBase, Paper } from "@mui/material";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";

import styles from "./Composer.module.css";

interface ComposerProps {
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    disabled?: boolean;
    placeholder?: string;
}

const Composer = ({ value, onChange, onSubmit, disabled, placeholder }: ComposerProps) => {
    const canSend = !disabled && value.trim().length > 0;

    const handleKeyDown = (e: KeyboardEvent) => {
        // isComposing: don't send while an IME (Unikey/Telex) is composing text
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSend) onSubmit();
        }
    };

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (canSend) onSubmit();
    };

    return (
        <Paper component="form" variant="outlined" className={styles.composer} onSubmit={handleSubmit}>
            {/* multiline + maxRows gives the auto-growing textarea for free */}
            <InputBase
                multiline
                maxRows={8}
                fullWidth
                autoFocus
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                disabled={disabled}
                className={styles.input}
            />
            <IconButton type="submit" disabled={!canSend} aria-label="Send" className={styles.send}>
                <ArrowUpwardIcon fontSize="small" />
            </IconButton>
        </Paper>
    );
};

export default Composer
