import { useState, type FormEvent } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router-dom";
import { Alert, Button, Container, Divider, Link, TextField, Typography } from "@mui/material";
import GoogleIcon from "@mui/icons-material/Google";
import GitHubIcon from "@mui/icons-material/GitHub";

import { useAuthActions } from "../store/useAuthStore";
import { oauthLoginUrl } from "../services/auth";
import styles from "./Auth.module.css";

// Error codes sent by the backend in /login?error=<code> after a failed OAuth flow
const OAUTH_ERRORS: Record<string, string> = {
    access_denied: "Sign-in was cancelled.",
    email_not_verified: "Your account's email is not verified with the provider.",
    no_email: "The provider did not share an email address.",
    oauth_failed: "Social sign-in failed. Please try again.",
};

const Login = () => {
    const [params] = useSearchParams();
    const oauthError = params.get("error");

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState<string | null>(
        oauthError ? (OAUTH_ERRORS[oauthError] ?? OAUTH_ERRORS.oauth_failed) : null,
    );
    const [loading, setLoading] = useState(false);

    const { login } = useAuthActions();
    const navigate = useNavigate();

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        setLoading(true);

        try {
            await login(email, password);
            navigate("/", { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : "Login failed");
        } finally {
            setLoading(false);
        }
    };

    return (
        <Container maxWidth="xs" className={styles.page}>
            <div className={styles.box}>
                <span className={styles.brand}>Research Assistant</span>
                <Typography variant="h4" component="h1" className={styles.title}>
                    Log in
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
                        autoComplete="current-password"
                        required
                        fullWidth
                    />

                    {error && <Alert severity="error">{error}</Alert>}

                    <Button type="submit" variant="contained" size="large" disabled={loading}>
                        {loading ? "Logging in..." : "Log in"}
                    </Button>
                </form>

                <Divider className={styles.divider}>or continue with</Divider>

                <div className={styles.oauthRow}>
                    <Button
                        href={oauthLoginUrl("google")}
                        variant="outlined"
                        color="inherit"
                        fullWidth
                        startIcon={<GoogleIcon />}
                    >
                        Google
                    </Button>
                    <Button
                        href={oauthLoginUrl("github")}
                        variant="outlined"
                        color="inherit"
                        fullWidth
                        startIcon={<GitHubIcon />}
                    >
                        GitHub
                    </Button>
                </div>

                <Typography variant="body2" color="text.secondary" className={styles.footer}>
                    No account yet?{" "}
                    <Link component={RouterLink} to="/register">
                        Sign up
                    </Link>
                </Typography>
            </div>
        </Container>
    );
};

export default Login
