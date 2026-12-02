import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CircularProgress, Typography } from "@mui/material";

import { useAuthActions } from "../store/useAuthStore";
import styles from "./Auth.module.css";

/**
 * Backend redirects here as:
 * /oauth-success?access_token=...&refresh_token=...
 * (see server/auth/router.py::oauth_callback)
 */
const OAuthSuccess = () => {
    const [params] = useSearchParams();
    const { setTokensFromOAuth } = useAuthActions();
    const navigate = useNavigate();

    useEffect(() => {
        const access = params.get("access_token");
        const refresh = params.get("refresh_token");

        if (access && refresh) {
            setTokensFromOAuth(access, refresh);
            navigate("/", { replace: true });
        } else {
            navigate("/login", { replace: true });
        }
        // Should only run once on mount
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <div className={styles.loading}>
            <CircularProgress size={20} />
            <Typography color="text.secondary">Signing you in...</Typography>
        </div>
    );
};

export default OAuthSuccess
