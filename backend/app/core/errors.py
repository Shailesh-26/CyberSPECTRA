"""Consistent, safe error responses. Inputs (such as passwords) are never echoed back."""

import logging

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

log = logging.getLogger("cyberspectra")

FIELD_MESSAGES = {
    "missing": "This field is required.",
    "string_too_short": "This is too short.",
    "string_too_long": "This is too long.",
    "value_error": None,  # use the validator's own message
    "enum": "Choose one of the listed options.",
    "literal_error": "Choose one of the listed options.",
    "uuid_parsing": "This is not a valid ID.",
}


def _message(error: dict) -> str:
    preset = FIELD_MESSAGES.get(error.get("type", ""))
    if preset:
        return preset
    msg = str(error.get("msg", "This value is not valid."))
    return msg.removeprefix("Value error, ")


class FieldError(Exception):
    """Raise for a problem with one field that Pydantic cannot check (e.g. password strength)."""

    def __init__(self, field: str, message: str, status_code: int = status.HTTP_422_UNPROCESSABLE_CONTENT) -> None:
        super().__init__(message)
        self.field, self.message, self.status_code = field, message, status_code


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(FieldError)
    async def field_error(_: Request, exc: FieldError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": "Some fields need attention.", "errors": [{"field": exc.field, "message": exc.message}]},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors = []
        for error in exc.errors():
            loc = [str(part) for part in error.get("loc", []) if part not in ("body", "query", "path")]
            errors.append({"field": ".".join(loc) or "request", "message": _message(error)})
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": "Some fields need attention.", "errors": errors},
        )

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        log.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "Something went wrong on our side. Try again in a moment."},
        )
