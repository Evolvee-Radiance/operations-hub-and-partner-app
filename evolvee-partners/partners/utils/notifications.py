import logging

from django.conf import settings
from django.contrib.auth.models import User
from django.core.mail import EmailMultiAlternatives
from django.db.models import Q
from django.template.loader import render_to_string

from partners.models import Partner, PartnerNotification, PartnerStatus
from partners.utils.portal_urls import get_portal_public_base


logger = logging.getLogger(__name__)


DEFAULT_STATUS_MESSAGES = {
    PartnerStatus.APPROVED: (
        "Your partner application has been approved!",
        "Welcome to the Evolvée Radiance partner program. Your creator ID, personal discount code, QR code, and referral tools are ready on your dashboard.",
    ),
    PartnerStatus.REJECTED: (
        "Your partner application was not approved",
        "Thank you for applying. We are unable to approve your application at this time.",
    ),
    PartnerStatus.SUSPENDED: (
        "Your partner account has been suspended",
        "Your partner account has been temporarily suspended. Please contact us if you have questions.",
    ),
}

NOTIFICATION_TYPES = {
    PartnerStatus.APPROVED: PartnerNotification.NotificationType.APPROVED,
    PartnerStatus.REJECTED: PartnerNotification.NotificationType.REJECTED,
    PartnerStatus.SUSPENDED: PartnerNotification.NotificationType.SUSPENDED,
}


def notify_new_application(partner: Partner) -> None:
    """Tell the applicant we received the form, and email every admin."""
    title = "We received your partner application"
    body = (
        "Thank you for applying to the Evolvée Radiance partner program. "
        "A member of the team will review it, usually within 1–3 business days. "
        "Your creator ID, discount code, and QR appear after approval."
    )
    PartnerNotification.objects.create(
        partner=partner,
        notification_type=PartnerNotification.NotificationType.GENERAL,
        title=title,
        message=body,
    )
    _send_partner_email(partner, title, body, partner.status)

    location = ", ".join(
        part for part in (partner.city, partner.region, partner.country) if part
    )
    admin_body = "\n".join(
        line
        for line in (
            f"{partner.partner_name} applied to the partner program.",
            f"Email: {partner.user.email}",
            f"Social / brand: {partner.social_handle or '—'}",
            f"Location: {location or '—'}",
            f"Notes: {partner.application_notes.strip()}" if partner.application_notes.strip() else "",
            "",
            f"Review the application: {_admin_partner_url(partner)}",
        )
        if line is not None
    )
    _send_admin_email(
        subject=f"New partner application — {partner.partner_name}",
        body=admin_body,
        reply_to=[partner.user.email] if partner.user.email else None,
    )


def notify_partner_status_change(
    partner: Partner,
    new_status: str,
    admin_message: str = "",
) -> PartnerNotification | None:
    if new_status not in DEFAULT_STATUS_MESSAGES:
        return None

    default_title, default_body = DEFAULT_STATUS_MESSAGES[new_status]
    title = default_title
    body = admin_message.strip() if admin_message else default_body

    notification = PartnerNotification.objects.create(
        partner=partner,
        notification_type=NOTIFICATION_TYPES[new_status],
        title=title,
        message=body,
    )

    _send_partner_email(partner, title, body, new_status)
    _send_admin_email(
        subject=f"Partner {partner.get_status_display().lower()} — {partner.partner_name}",
        body=(
            f"{partner.partner_name} ({partner.user.email}) is now {partner.get_status_display()}.\n\n"
            f"{body}\n\n"
            f"Open the record: {_admin_partner_url(partner)}"
        ),
    )
    return notification


def notify_partner_payment_updated(partner: Partner) -> None:
    title = "Payment details saved"
    body = (
        "Your payout information has been updated and is now visible to our team for future payments."
    )
    PartnerNotification.objects.create(
        partner=partner,
        notification_type=PartnerNotification.NotificationType.PAYMENT,
        title=title,
        message=body,
    )
    _send_partner_email(partner, title, body, partner.status)
    method = partner.get_payment_method_display() if partner.payment_method else "a payout method"
    _send_admin_email(
        subject=f"Payout details updated — {partner.partner_name}",
        body=(
            f"{partner.partner_name} saved {method} for payouts. "
            "The account details are on their admin record, not in this email.\n\n"
            f"Open the record: {_admin_partner_url(partner)}"
        ),
    )


def notify_partner_promo_assigned(partner: Partner, promo) -> PartnerNotification:
    expiry_text = ""
    if promo.expires_at:
        expiry_text = f" Valid until {promo.expires_at:%B %d, %Y at %H:%M UTC}."

    title = f"New promo code: {promo.code}"
    body = (
        f"You have been assigned the promo code {promo.code} ({promo.title}). "
        f"Share it with your audience alongside your personal code.{expiry_text}"
    )
    if promo.description:
        body = f"{body}\n\n{promo.description}"

    notification = PartnerNotification.objects.create(
        partner=partner,
        notification_type=PartnerNotification.NotificationType.GENERAL,
        title=title,
        message=body,
    )

    _send_partner_email(partner, title, body, partner.status)
    return notification


def staff_notification_recipients() -> list[str]:
    """Active staff and superusers, plus any extra addresses in the environment."""
    found: list[str] = []
    seen: set[str] = set()

    def add(address: str) -> None:
        cleaned = (address or "").strip()
        key = cleaned.lower()
        if key in seen or cleaned.count("@") != 1:
            return
        local, domain = cleaned.split("@")
        if not local or "." not in domain:
            return
        seen.add(key)
        found.append(cleaned)

    configured = getattr(settings, "ADMIN_NOTIFICATION_EMAILS", []) or []
    if isinstance(configured, str):
        configured = configured.split(",")
    for address in configured:
        add(address)

    staff = User.objects.filter(is_active=True).filter(Q(is_staff=True) | Q(is_superuser=True))
    for user in staff:
        add(user.email)
        if not (user.email or "").strip():
            add(user.username)
    return found


def _send_partner_email(partner: Partner, subject: str, body: str, status: str) -> None:
    if not partner.user.email:
        logger.warning("Skipped partner email %s: %s has no email", subject, partner.pk)
        return

    context = {
        "partner": partner,
        "subject": subject,
        "body": body,
        "status": status,
        "brand_name": settings.BRAND_NAME,
        "portal_url": f"{get_portal_public_base()}/",
        "profile_url": f"{get_portal_public_base()}/profile/",
    }
    text_message = render_to_string("partners/emails/status_notification.txt", context)
    html_message = render_to_string("partners/emails/status_notification.html", context)
    _deliver(
        subject=f"{settings.BRAND_NAME} Partners — {subject}",
        body=text_message,
        recipients=[partner.user.email],
        html_message=html_message,
    )


def _send_admin_email(*, subject: str, body: str, reply_to: list[str] | None = None) -> None:
    recipients = staff_notification_recipients()
    if not recipients:
        logger.warning("Skipped admin email %s: no staff addresses", subject)
        return

    context = {
        "subject": subject,
        "body": body,
        "brand_name": settings.BRAND_NAME,
    }
    text_message = render_to_string("partners/emails/admin_notification.txt", context)
    html_message = render_to_string("partners/emails/admin_notification.html", context)
    _deliver(
        subject=f"{settings.BRAND_NAME} Partners — {subject}",
        body=text_message,
        recipients=recipients,
        html_message=html_message,
        reply_to=reply_to,
    )


def _admin_partner_url(partner: Partner) -> str:
    return f"{get_portal_public_base()}/admin/partners/partner/{partner.pk}/change/"


def _deliver(
    *,
    subject: str,
    body: str,
    recipients: list[str],
    html_message: str | None = None,
    reply_to: list[str] | None = None,
) -> None:
    for address in recipients:
        try:
            message = EmailMultiAlternatives(
                subject=subject,
                body=body,
                from_email=settings.DEFAULT_FROM_EMAIL,
                to=[address],
                reply_to=reply_to or None,
            )
            if html_message:
                message.attach_alternative(html_message, "text/html")
            message.send(fail_silently=False)
        except Exception:
            logger.exception("Could not send %s to %s", subject, address)
