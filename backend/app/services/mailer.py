"""Sends email. Without SMTP settings, development prints the email in the backend terminal
so you can copy links (password reset, invitations). Production never prints tokens."""

import logging
import smtplib
from email.message import EmailMessage

from app.core.config import get_settings

log = logging.getLogger("cyberspectra")


def send(to: str, subject: str, body: str) -> bool:
    settings = get_settings()
    if settings.smtp_host:
        message = EmailMessage()
        message["From"], message["To"], message["Subject"] = settings.smtp_from, to, subject
        message.set_content(body)
        try:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
                smtp.starttls()
                if settings.smtp_user and settings.smtp_password:
                    smtp.login(settings.smtp_user, settings.smtp_password)
                smtp.send_message(message)
            return True
        except (OSError, smtplib.SMTPException):
            log.exception("Email to %s could not be sent", to.split("@")[-1])
            return False
    if settings.is_production:
        log.warning("Email not sent: SMTP is not configured (subject: %s)", subject)
        return False
    print(f"\n----- EMAIL (development, not sent) -----\nTo: {to}\nSubject: {subject}\n\n{body}\n-----------------------------------------\n")
    return True
