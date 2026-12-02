FROM python:3.13-slim-trixie
COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /uvx /bin/

RUN useradd -m -u 1000 python
WORKDIR /usr/src/app
RUN chown python:python /usr/src/app
USER python

ENV UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never

COPY --chown=python:python pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/home/python/.cache/uv,uid=1000 \
    uv sync --locked --no-install-project --no-dev

COPY --chown=python:python . .
RUN --mount=type=cache,target=/home/python/.cache/uv,uid=1000 \
    uv sync --locked --no-dev

CMD ["uv", "run", "--no-sync", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
