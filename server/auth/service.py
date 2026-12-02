from typing import Optional


async def get_user_by_email(pool, email: str) -> Optional[dict]:
    async with pool.connection() as conn:
        cur = await conn.execute(
            "SELECT id, email, hashed_password, provider FROM users WHERE email = %s",
            (email,),
        )
        return await cur.fetchone()


async def get_user_by_id(pool, user_id: str) -> Optional[dict]:
    async with pool.connection() as conn:
        cur = await conn.execute(
            "SELECT id, email FROM users WHERE id = %s", (user_id,)
        )
        return await cur.fetchone()


async def create_local_user(pool, email: str, hashed_password: str) -> dict:
    async with pool.connection() as conn:
        cur = await conn.execute(
            """
            INSERT INTO users (email, hashed_password, provider)
            VALUES (%s, %s, 'local')
            RETURNING id, email
            """,
            (email, hashed_password),
        )
        return await cur.fetchone()


async def upsert_oauth_user(pool, email: str, provider: str, provider_id: str) -> dict:
    """
    If email exists, update the provider and provider_id. If not, insert a new user.
    """
    async with pool.connection() as conn:
        cur = await conn.execute(
            """
            INSERT INTO users (email, provider, provider_id)
            VALUES (%s, %s, %s)
            ON CONFLICT (email) DO UPDATE
                SET provider = EXCLUDED.provider,
                    provider_id = EXCLUDED.provider_id
            RETURNING id, email
            """,
            (email, provider, provider_id),
        )
        return await cur.fetchone()
