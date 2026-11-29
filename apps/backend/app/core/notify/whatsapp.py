import logging
import re
from copy import deepcopy
from typing import Any

import httpx

from app.core.config import settings

logger = logging.getLogger("karamstay.notify.whatsapp")


class WhatsAppSendError(Exception):
    pass


def normalize_whatsapp_phone(phone: str) -> str:
    """Normalize a phone number to E.164 digits without '+' for Meta Cloud API.

    10-digit Indian numbers default to country code '91' (e.g. '9810000010' -> '919810000010').
    11-digit numbers with leading '0' strip the '0' and prepend '91'.
    """
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10:
        return f"91{digits}"
    return digits


def _sanitize_param_text(text: str, max_len: int = 1024) -> str:
    """Collapse newlines/tabs/repeated spaces so Meta Cloud API never rejects #132018."""
    return re.sub(r"\s+", " ", text).strip()[:max_len]


def _sanitize_components(components: list[dict[str, Any]] | None) -> list[dict[str, Any]] | None:
    if not components:
        return None
    sanitized = deepcopy(components)
    for comp in sanitized:
        for param in comp.get("parameters", []):
            if param.get("type") == "text" and isinstance(param.get("text"), str):
                param["text"] = _sanitize_param_text(param["text"])
    return sanitized


def is_configured() -> bool:
    token = (settings.whatsapp_cloud_api_token or "").strip()
    phone_id = (settings.whatsapp_phone_number_id or "").strip()
    return bool(token and token != "REPLACE_ME" and phone_id and phone_id != "REPLACE_ME")


def send_template_message(
    *,
    to: str,
    template_name: str,
    language_code: str | None = None,
    components: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Send a pre-approved WhatsApp template message via the Meta Cloud API.

    Returns {"status": "skipped", ...} when credentials are not configured, so
    callers (e.g. OTP delivery) can run in local/test environments without a
    live WhatsApp Business account.
    """
    if not is_configured():
        logger.warning("WhatsApp Cloud API not configured; skipping send to %s (%s)", to, template_name)
        return {"status": "skipped", "reason": "not_configured"}

    dest_phone = normalize_whatsapp_phone(to)
    lang = (language_code or settings.whatsapp_template_language or "en_US").strip()
    url = f"{settings.whatsapp_api_base_url}/{settings.whatsapp_phone_number_id}/messages"
    payload: dict[str, Any] = {
        "messaging_product": "whatsapp",
        "to": dest_phone,
        "type": "template",
        "template": {
            "name": template_name,
            "language": {"code": lang},
        },
    }
    clean_components = _sanitize_components(components)
    if clean_components:
        payload["template"]["components"] = clean_components

    headers = {"Authorization": f"Bearer {settings.whatsapp_cloud_api_token}"}
    try:
        response = httpx.post(url, json=payload, headers=headers, timeout=10)
        response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        detail = f"HTTP {exc.response.status_code}: {exc.response.text}"
        logger.error("WhatsApp send rejected for %s (%s): %s", dest_phone, template_name, detail)
        raise WhatsAppSendError(detail) from exc
    except httpx.HTTPError as exc:
        logger.error("WhatsApp send failed for %s (%s): %s", dest_phone, template_name, exc)
        raise WhatsAppSendError(str(exc)) from exc
    return {"status": "sent", "response": response.json()}


def send_otp_template(
    *,
    to: str,
    code: str,
    template_name: str,
    language_code: str | None = None,
    include_copy_button: bool | None = None,
) -> dict[str, Any]:
    """Send a WhatsApp OTP template, supporting both Utility and Meta Authentication Copy-Code templates."""
    use_button = settings.whatsapp_otp_button_enabled if include_copy_button is None else include_copy_button
    components: list[dict[str, Any]] = [
        {
            "type": "body",
            "parameters": [{"type": "text", "text": code}],
        }
    ]
    if use_button:
        components.append(
            {
                "type": "button",
                "sub_type": "url",
                "index": "0",
                "parameters": [{"type": "text", "text": code}],
            }
        )
    return send_template_message(
        to=to,
        template_name=template_name,
        language_code=language_code,
        components=components,
    )
