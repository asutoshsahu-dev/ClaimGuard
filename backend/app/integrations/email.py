import smtplib
from email.message import EmailMessage
from typing import Protocol

import httpx

from app.config import Settings
from app.services.circuit_breaker import email_circuit


class EmailProvider(Protocol):
    enabled: bool

    def send(self, to_email: str, subject: str, body_text: str) -> None: ...


class DisabledEmailProvider:
    enabled = False

    def send(self, to_email: str, subject: str, body_text: str) -> None:
        raise RuntimeError("Email provider is not configured.")


class ResendEmailProvider:
    enabled = True

    def __init__(self, settings: Settings) -> None:
        self.api_key = settings.email_api_key
        self.sender = settings.email_from

    def send(self, to_email: str, subject: str, body_text: str) -> None:
        email_circuit.before_call()
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    json={
                        "from": self.sender,
                        "to": [to_email],
                        "subject": subject,
                        "text": body_text,
                    },
                )
                resp.raise_for_status()
            email_circuit.record_success()
        except Exception:
            email_circuit.record_failure()
            raise


class SmtpEmailProvider:
    enabled = True

    def __init__(self, settings: Settings) -> None:
        self.host = settings.smtp_host
        self.port = settings.smtp_port
        self.username = settings.smtp_username
        self.password = settings.smtp_password
        self.sender = settings.email_from

    def send(self, to_email: str, subject: str, body_text: str) -> None:
        msg = EmailMessage()
        msg["From"] = self.sender
        msg["To"] = to_email
        msg["Subject"] = subject
        msg.set_content(body_text)
        with smtplib.SMTP(self.host, self.port, timeout=15) as server:
            server.starttls()
            if self.username:
                server.login(self.username, self.password)
            server.send_message(msg)


def get_email_provider(settings: Settings) -> EmailProvider:
    provider = settings.email_provider.lower()
    if provider == "resend" and settings.email_api_key:
        return ResendEmailProvider(settings)
    if provider == "smtp" and settings.smtp_host:
        return SmtpEmailProvider(settings)
    return DisabledEmailProvider()
