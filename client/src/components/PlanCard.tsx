import { Box, Button, Chip, List, ListItem, ListItemText, Paper, TextField, Typography } from "@mui/material";

import type { Turn } from "../types";
import styles from "./PlanCard.module.css";

interface PlanCardProps {
    plan: NonNullable<Turn["plan"]>;
    feedback: string;
    onFeedback: (value: string) => void;
    onApprove: () => void;
}

const PlanCard = ({ plan, feedback, onFeedback, onApprove }: PlanCardProps) => {
    return (
        <Paper variant="outlined" className={styles.card}>
            <Box>
                <Typography variant="caption" color="text.secondary">
                    Question
                </Typography>
                <Typography className={styles.question}>{plan.question}</Typography>
            </Box>

            <Box>
                <Typography variant="caption" color="text.secondary">
                    Search plan
                </Typography>
                <List disablePadding>
                    {plan.tasks.map((task, i) => (
                        <ListItem key={i} divider disableGutters>
                            <Chip size="small" variant="outlined" color="primary" label={task.team} className={styles.chip} />
                            <ListItemText
                                primary={task.team === "web_search" ? task.web_query : task.paper_query?.title}
                            />
                        </ListItem>
                    ))}
                </List>
            </Box>

            <TextField
                label="Feedback on the plan (leave blank to approve)"
                value={feedback}
                onChange={(e) => onFeedback(e.target.value)}
                multiline
                minRows={2}
                fullWidth
            />
            <div className={styles.actions}>
                <Button variant="contained" onClick={onApprove}>
                    {feedback.trim() ? "Revise plan" : "Approve & run"}
                </Button>
            </div>
        </Paper>
    );
};

export default PlanCard
