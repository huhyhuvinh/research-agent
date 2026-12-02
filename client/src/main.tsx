import { createRoot } from "react-dom/client";
import { BrowserRouter as Router } from "react-router-dom";
import { CssBaseline, StyledEngineProvider, ThemeProvider } from "@mui/material";

import "./index.css";
import { theme } from "./theme";
import App from "./App.tsx";

// injectFirst: MUI's styles go first in <head>, so our CSS Modules win on equal specificity
createRoot(document.getElementById("root")!).render(
    <StyledEngineProvider injectFirst>
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Router>
                <App />
            </Router>
        </ThemeProvider>
    </StyledEngineProvider>,
);
