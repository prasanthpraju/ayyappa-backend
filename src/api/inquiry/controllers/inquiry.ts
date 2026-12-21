
import { randomInt } from "node:crypto";

const ADMIN_EMAIL =
  process.env.INQUIRY_ADMIN_EMAIL ||
  "sriayyappakshetram1973@gmail.com";

const EMAIL_FROM = process.env.EMAIL_FROM;

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };

    return entities[char];
  });

export default {
  async create(ctx: any) {
    try {
      const body = ctx.request.body;

      const name = body?.name?.trim();
      const phone = body?.phone?.trim();
      const email = body?.email?.trim().toLowerCase();
      const subject = body?.subject?.trim();
      const message = body?.message?.trim();

      if (!name || !phone || !email || !subject || !message) {
        return ctx.badRequest("All inquiry fields are required.");
      }

      if (
        name.length > 120 ||
        phone.length > 20 ||
        subject.length > 150 ||
        message.length > 5000
      ) {
        return ctx.badRequest(
          "One or more fields exceed the allowed length.",
        );
      }

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailPattern.test(email)) {
        return ctx.badRequest("Please enter a valid email address.");
      }

      const referenceId = `SAK-INQ-${Date.now()}-${randomInt(1000, 9999)}`;

      // 1. Save inquiry first
      const inquiry = await strapi
        .documents("api::inquiry.inquiry" as any)
        .create({
          data: {
            referenceId,
            name,
            phone,
            email,
            subject,
            message,
            status: "NEW",
          } as any,
        });

      // 2. Send customer and admin emails
      const safeName = escapeHtml(name);
      const safePhone = escapeHtml(phone);
      const safeEmail = escapeHtml(email);
      const safeSubject = escapeHtml(subject);
      const safeMessage = escapeHtml(message).replace(/\n/g, "<br />");

      const emailService = strapi
        .plugin("email")
        .service("email");

      const emailJobs = [
        // Customer confirmation
        emailService.send({
          to: email,
          from: EMAIL_FROM,
          replyTo: ADMIN_EMAIL,
          subject: `Inquiry Received - ${referenceId}`,
          text: `
Dear ${name},

Swamiye Saranam Ayyappa!

Thank you for contacting Sri Ayyappa Kshetram.

We have successfully received your inquiry.

Inquiry Reference: ${referenceId}
Subject: ${subject}

Our temple office will review your inquiry and get back to you.

Please keep your reference number for future communication.

Regards,
Sri Ayyappa Kshetram
${ADMIN_EMAIL}
          `,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;color:#333;">
              <h2 style="color:#7b241c;">Swamiye Saranam Ayyappa!</h2>

              <p>Dear ${safeName},</p>

              <p>Thank you for contacting <strong>Sri Ayyappa Kshetram</strong>.</p>

              <p>We have successfully received your inquiry. Our temple office will review your message and get back to you.</p>

              <div style="background:#f8f1e8;padding:16px;border-radius:8px;margin:20px 0;">
                <p><strong>Inquiry Reference:</strong> ${referenceId}</p>
                <p><strong>Subject:</strong> ${safeSubject}</p>
              </div>

              <p>Please keep your reference number for future communication.</p>

              <p>Regards,<br/><strong>Sri Ayyappa Kshetram</strong></p>
            </div>
          `,
        }),

        // Temple office notification
        emailService.send({
          to: ADMIN_EMAIL,
          from: EMAIL_FROM,
          replyTo: email,
          subject: `New Inquiry - ${referenceId} - ${subject}`,
          text: `
New inquiry received from the temple website.

Reference: ${referenceId}
Name: ${name}
Phone: ${phone}
Email: ${email}
Subject: ${subject}

Message:
${message}
          `,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:650px;margin:auto;padding:24px;color:#333;">
              <h2 style="color:#7b241c;">New Temple Website Inquiry</h2>

              <p>A new inquiry has been submitted through the Sri Ayyappa Kshetram website.</p>

              <div style="background:#f8f1e8;padding:16px;border-radius:8px;margin:20px 0;">
                <p><strong>Reference:</strong> ${referenceId}</p>
                <p><strong>Name:</strong> ${safeName}</p>
                <p><strong>Phone:</strong> ${safePhone}</p>
                <p><strong>Email:</strong> ${safeEmail}</p>
                <p><strong>Subject:</strong> ${safeSubject}</p>
              </div>

              <h3>Customer Message</h3>
              <div style="background:#f7f7f7;padding:16px;border-radius:8px;line-height:1.6;">
                ${safeMessage}
              </div>

              <p style="margin-top:20px;">
                You can reply directly to this email to contact the customer.
              </p>
            </div>
          `,
        }),
      ];

      const emailResults = await Promise.allSettled(emailJobs);

      emailResults.forEach((result, index) => {
        if (result.status === "rejected") {
          strapi.log.error(
            `Inquiry email ${index === 0 ? "customer confirmation" : "admin notification"} failed for ${referenceId}`,
            result.reason,
          );
        }
      });

      ctx.status = 201;
      ctx.body = {
        success: true,
        message: "Your inquiry has been received.",
        data: {
          id: inquiry.documentId,
          referenceId,
          name,
          subject,
          createdAt: inquiry.createdAt,
        },
      };
    } catch (error) {
      strapi.log.error("Inquiry submission failed", error);

      return ctx.internalServerError(
        "Unable to submit your inquiry. Please try again.",
      );
    }
  },
};
