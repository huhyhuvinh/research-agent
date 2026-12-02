import { Routes, Route } from "react-router-dom";

import ProtectedRoute from "./components/ProtectedRoute";
import ChatLayout from "./components/ChatLayout";
import Login from "./components/Login";
import Register from "./components/Register";
import OAuthSuccess from "./components/OAuthSuccess";
import Chat from "./components/Chat";

const App = () => {
    return (
        <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/oauth-success" element={<OAuthSuccess />} />

            <Route element={<ProtectedRoute />}>
                <Route element={<ChatLayout />}>
                    <Route path="/" element={<Chat />} />
                    <Route path="/chat/:threadId" element={<Chat />} />
                </Route>
            </Route>
        </Routes>
    );
};

export default App;
