import { useEffect } from "react";
import { Link as RouterLink, useMatch } from "react-router-dom";
import { Button, Divider, IconButton, List, ListItemButton, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";

import { useAuthActions } from "../store/useAuthStore";
import { useThreadActions, useThreads, useThreadsLoaded } from "../store/useThreadStore";
import styles from "./Sidebar.module.css";

interface SidebarProps {
    onClose: () => void;
    onNavigate: () => void;
}

const Sidebar = ({ onClose, onNavigate }: SidebarProps) => {
    const threads = useThreads();
    const loaded = useThreadsLoaded();
    const { fetchThreads, reset } = useThreadActions();
    const { logout } = useAuthActions();
    // Sidebar lives in a parent route, so useParams can't see :threadId, useMatch can
    const activeId = useMatch("/chat/:threadId")?.params.threadId;

    useEffect(() => {
        fetchThreads();
    }, [fetchThreads]);

    const handleLogout = () => {
        reset(); // don't leak the previous user's chats to the next login
        logout();
    };

    return (
        <div className={styles.root}>
            <div className={styles.head}>
                <span className={styles.brand}>Research Assistant</span>
                <IconButton size="small" onClick={onClose} aria-label="Close sidebar">
                    <ChevronLeftIcon />
                </IconButton>
            </div>

            <div className={styles.newChat}>
                <Button
                    component={RouterLink}
                    to="/"
                    variant="outlined"
                    color="inherit"
                    fullWidth
                    startIcon={<AddIcon />}
                    onClick={onNavigate}
                >
                    New chat
                </Button>
            </div>

            <Typography variant="caption" color="text.secondary" className={styles.label}>
                Chat history
            </Typography>

            <List dense disablePadding className={styles.list}>
                {threads.map((t) => (
                    <ListItemButton
                        key={t.thread_id}
                        component={RouterLink}
                        to={`/chat/${t.thread_id}`}
                        selected={t.thread_id === activeId}
                        onClick={onNavigate}
                        title={t.title}
                        className={styles.item}
                    >
                        <Typography variant="body2" noWrap>
                            {t.title}
                        </Typography>
                    </ListItemButton>
                ))}
                {loaded && threads.length === 0 && (
                    <Typography variant="body2" color="text.secondary" className={styles.empty}>
                        No chats yet
                    </Typography>
                )}
            </List>

            <Divider />
            <div className={styles.foot}>
                <Button size="small" color="inherit" onClick={handleLogout}>
                    Log out
                </Button>
            </div>
        </div>
    );
};

export default Sidebar
