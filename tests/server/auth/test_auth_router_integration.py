import pytest
import httpx
from fastapi.testclient import TestClient


class TestAuthIntegration:
    @pytest.mark.asyncio
    async def test_register_new_user(self, test_app, test_pool):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post("/api/auth/register", json={
                "email": "newuser@test.com",
                "password": "password123"
            })
            assert resp.status_code == 201
            data = resp.json()
            assert data["email"] == "newuser@test.com"
            assert "id" in data

            # Verify user in DB
            async with test_pool.connection() as conn:
                cur = await conn.execute(
                    "SELECT * FROM users WHERE email = %s", ("newuser@test.com",)
                )
                row = await cur.fetchone()
            assert row is not None
            assert row["email"] == "newuser@test.com"
            assert row["provider"] == "local"

    @pytest.mark.asyncio
    async def test_register_duplicate_email_400(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            await client.post("/api/auth/register", json={
                "email": "duplicate@test.com",
                "password": "password123"
            })
            resp = await client.post("/api/auth/register", json={
                "email": "duplicate@test.com",
                "password": "password456"
            })
            assert resp.status_code == 400
            assert "already registered" in resp.json()["detail"].lower()

    @pytest.mark.asyncio
    async def test_login_success(self, test_app, test_pool):
        # Create user directly in DB
        from server.auth.security import hash_password
        async with test_pool.connection() as conn:
            await conn.execute(
                "INSERT INTO users (id, email, hashed_password, provider) VALUES (%s, %s, %s, %s)",
                ("33333333-3333-3333-3333-333333333333", "login@test.com", hash_password("testpass"), "local")
            )

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post("/api/auth/login", data={
                "username": "login@test.com",
                "password": "testpass"
            })
            assert resp.status_code == 200
            data = resp.json()
            assert "access_token" in data
            assert "refresh_token" in data

    @pytest.mark.asyncio
    async def test_login_wrong_password_401(self, test_app, test_pool):
        from server.auth.security import hash_password
        async with test_pool.connection() as conn:
            await conn.execute(
                "INSERT INTO users (id, email, hashed_password, provider) VALUES (%s, %s, %s, %s)",
                ("44444444-4444-4444-4444-444444444444", "wrongpass@test.com", hash_password("correct"), "local")
            )

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post("/api/auth/login", data={
                "username": "wrongpass@test.com",
                "password": "wrong"
            })
            assert resp.status_code == 401

    @pytest.mark.asyncio
    async def test_login_nonexistent_user_401(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post("/api/auth/login", data={
                "username": "nonexistent@test.com",
                "password": "password"
            })
            assert resp.status_code == 401

    @pytest.mark.asyncio
    async def test_refresh_token(self, test_app):
        from server.auth.security import create_refresh_token
        refresh_token = create_refresh_token("00000000-0000-0000-0000-000000000001")

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post("/api/auth/refresh", json={
                "refresh_token": refresh_token
            })
            assert resp.status_code == 200
            data = resp.json()
            assert "access_token" in data
            assert "refresh_token" in data

    @pytest.mark.asyncio
    async def test_refresh_invalid_token_401(self, test_app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post("/api/auth/refresh", json={
                "refresh_token": "invalid.token.here"
            })
            assert resp.status_code == 401

    @pytest.mark.asyncio
    async def test_refresh_wrong_token_type_401(self, test_app):
        from server.auth.security import create_access_token
        access_token = create_access_token("00000000-0000-0000-0000-000000000001")

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=test_app), base_url="http://test") as client:
            resp = await client.post("/api/auth/refresh", json={
                "refresh_token": access_token
            })
            assert resp.status_code == 401
            assert "invalid token type" in resp.json()["detail"].lower()