import { createTheme } from "@mui/material/styles";

export const theme = createTheme({
    // Exposes the palette as CSS variables (--mui-palette-primary-main, ...) for CSS Modules. Needs MUI v6+
    cssVariables: true,
    palette: {
        mode: "light",
        primary: { main: "#2b4c7e", dark: "#1f3a61" },
        error: { main: "#9b4634" },
        background: { default: "#eee9de", paper: "#f7f4ec" },
        text: { primary: "#22262b", secondary: "#5b5f57" },
        divider: "#cfc6b0",
    },
    shape: { borderRadius: 8 },
    typography: {
        fontFamily: '"IBM Plex Sans", system-ui, -apple-system, sans-serif',
        h4: { fontFamily: '"Source Serif 4", Georgia, "Times New Roman", serif', fontWeight: 600 },
        button: { textTransform: "none", fontWeight: 500 },
    },
    components: {
        MuiButton: { defaultProps: { disableElevation: true } },
    },
});
