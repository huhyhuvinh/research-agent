import { useState } from "react";
import { Outlet } from "react-router-dom";
import { Drawer, IconButton, useMediaQuery, useTheme } from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";

import Sidebar from "./Sidebar";
import styles from "./ChatLayout.module.css";

const ChatLayout = () => {
    const theme = useTheme();
    // noSsr: read the real value on first render (no server rendering here)
    const isMobile = useMediaQuery(theme.breakpoints.down("md"), { noSsr: true });
    const [open, setOpen] = useState(!isMobile);

    const drawerClass = open && !isMobile ? `${styles.drawer} ${styles.drawerDocked}` : styles.drawer;

    return (
        <div className={styles.shell}>
            <Drawer
                variant={isMobile ? "temporary" : "persistent"}
                open={open}
                onClose={() => setOpen(false)}
                className={drawerClass}
                slotProps={{ paper: { className: styles.drawerPaper } }}
            >
                <Sidebar onClose={() => setOpen(false)} onNavigate={() => isMobile && setOpen(false)} />
            </Drawer>

            <main className={styles.main}>
                {!open && (
                    <IconButton onClick={() => setOpen(true)} aria-label="Open sidebar" className={styles.openButton}>
                        <MenuIcon />
                    </IconButton>
                )}
                <Outlet />
            </main>
        </div>
    );
};

export default ChatLayout
