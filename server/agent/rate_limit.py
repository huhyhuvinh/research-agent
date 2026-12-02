import re
import functools
import time
from groq import RateLimitError


class DailyRateLimitError(Exception):
    def __init__(self, node: str, wait_seconds: float | None = None):
        self.node = node
        self.wait_seconds = wait_seconds
        message = f"Daily rate limit exceeded in node '{node}'"
        if wait_seconds:
            message += f", retry after {wait_seconds:.2f}s"
        super().__init__(message)


def parse_retry_seconds(value: str | None) -> float | None:
    if not value:
        return None
    try:
        return float(value)
    except ValueError:
        pass
    # "2m59.56s" or "7.66s"
    match = re.match(r"(?:(\d+)m)?([\d.]+)s", value)
    if match:
        minutes = float(match.group(1) or 0)
        seconds = float(match.group(2))
        return minutes * 60 + seconds
    return None

def is_rpd_and_wait(headers) -> tuple[bool, float | None]:
    remaining_requests = headers.get("x-ratelimit-remaining-requests")
    remaining_tokens = headers.get("x-ratelimit-remaining-tokens")
    retry_after = headers.get("retry-after")

    generic_wait = parse_retry_seconds(retry_after)

    # RPD
    if remaining_requests is not None and int(remaining_requests) == 0:
        wait = generic_wait or parse_retry_seconds(headers.get("x-ratelimit-reset-requests"))
        return True, wait

    # TPM
    if remaining_tokens is not None and int(remaining_tokens) == 0:
        wait = generic_wait or parse_retry_seconds(headers.get("x-ratelimit-reset-tokens"))
        return False, wait

    # Unknown type
    return False, generic_wait

def with_rate_limit_handling(fn, max_retries: int=3, default_wait: float=5.0):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        last_error = None

        for _ in range(max_retries):
            try:
                return fn(*args, **kwargs)
            except RateLimitError as e:
                last_error = e
                headers = getattr(e.response, "headers", {}) or {}
                is_rpd, wait_seconds = is_rpd_and_wait(headers)

                if is_rpd:
                    raise DailyRateLimitError(node=fn.__name__, wait_seconds=wait_seconds) from e

                time.sleep(wait_seconds or default_wait)

        raise last_error

    return wrapper
