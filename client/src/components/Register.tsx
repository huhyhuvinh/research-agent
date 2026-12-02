import { useState, type FormEvent } from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import { Alert, Button, Container, Link, TextField, Typography } from "@mui/material";

import { useAuthActions } from "../store/useAuthStore";
import styles from "./Auth.module.css";

const Register = () => {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    const { register, login } = useAuthActions();
    const navigate = useNavigate();

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        setLoading(true);

        try {
            await register(email, password);
            // Auto-login right after registering, instead of making the user log in again
            await login(email, password);
            navigate("/", { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : "Registration failed");
        } finally {
            setLoading(false);
        }
    };

    return (
        <Container maxWidth="xs" className={styles.page}>
            <div className={styles.box}>
                <span className={styles.brand}>Research Assistant</span>
                <Typography variant="h4" component="h1" className={styles.title}>
                    Sign up
                </Typography>

                <form className={styles.form} onSubmit={handleSubmit}>
                    <TextField
                        label="Email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        autoComplete="email"
                        required
                        fullWidth
                    />
                    <TextField
                        label="Password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="new-password"
                        helperText="At least 8 characters"
                        slotProps={{ htmlInput: { minLength: 8 } }}
                        required
                        fullWidth
                    />

                    {error && <Alert severity="error">{error}</Alert>}

                    <Button type="submit" variant="contained" size="large" disabled={loading}>
                        {loading ? "Creating account..." : "Sign up"}
                    </Button>
                </form>

                <Typography variant="body2" color="text.secondary" className={styles.footer}>
                    Already have an account?{" "}
                    <Link component={RouterLink} to="/login">
                        Log in
                    </Link>
                </Typography>
            </div>
        </Container>
    );
};

export default Register
