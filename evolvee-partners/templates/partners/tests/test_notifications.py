from django.contrib.auth.models import User
from django.core import mail
from django.test import TestCase, override_settings
from django.urls import reverse

from partners.models import Partner, PartnerStatus
from partners.utils.notifications import notify_new_application, staff_notification_recipients


@override_settings(ADMIN_NOTIFICATION_EMAILS="hello@evolveeradiance.com")
class ApplicationEmailTests(TestCase):
    def setUp(self):
        User.objects.create_user(
            username="kdaro1500@gmail.com",
            email="kdaro1500@gmail.com",
            password="staff-pass-1",
            is_staff=True,
        )
        User.objects.create_superuser(
            username="owner",
            email="",
            password="staff-pass-1",
        )

    def test_staff_addresses_include_username_when_email_is_blank(self):
        User.objects.filter(username="owner").update(email="")
        owner = User.objects.get(username="owner")
        owner.email = ""
        owner.username = "owner@evolveeradiance.com"
        owner.save(update_fields=["email", "username"])

        addresses = staff_notification_recipients()
        self.assertIn("kdaro1500@gmail.com", addresses)
        self.assertIn("owner@evolveeradiance.com", addresses)
        self.assertIn("hello@evolveeradiance.com", addresses)

    def test_apply_emails_partner_and_each_admin(self):
        response = self.client.post(
            reverse("partners:apply"),
            {
                "first_name": "Amina",
                "last_name": "Cole",
                "email": "amina@example.com",
                "password": "partner-pass-1",
                "partner_name": "Amina Cole",
                "social_handle": "@aminacole",
                "continent": "Asia",
                "country_code": "SG",
                "city": "Singapore",
                "application_notes": "I share skincare reviews.",
            },
        )
        self.assertEqual(response.status_code, 302)
        recipients = sorted(message.to[0] for message in mail.outbox)
        self.assertEqual(
            recipients,
            [
                "amina@example.com",
                "hello@evolveeradiance.com",
                "kdaro1500@gmail.com",
            ],
        )
        admin_mail = next(message for message in mail.outbox if message.to == ["kdaro1500@gmail.com"])
        self.assertIn("Amina Cole", admin_mail.subject)
        self.assertIn("amina@example.com", admin_mail.body)
        self.assertEqual(admin_mail.reply_to, ["amina@example.com"])

    def test_inactive_staff_are_not_emailed(self):
        User.objects.filter(username="kdaro1500@gmail.com").update(is_active=False)
        user = User.objects.create_user(
            username="new@example.com",
            email="new@example.com",
            password="partner-pass-1",
        )
        partner = Partner.objects.create(user=user, partner_name="New Creator", status=PartnerStatus.PENDING)
        notify_new_application(partner)
        recipients = sorted(message.to[0] for message in mail.outbox)
        self.assertNotIn("kdaro1500@gmail.com", recipients)
        self.assertIn("new@example.com", recipients)
