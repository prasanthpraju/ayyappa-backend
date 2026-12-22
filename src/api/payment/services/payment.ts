import { factories } from "@strapi/strapi";
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";

const PAYMENT_UID = "api::payment.payment";
const BOOKING_UID = "api::booking.booking";
const CUSTOMER_UID = "api::customer.customer";
const DONATION_UID = "api::donation.donation";

const PENDING = "PENDING_VERIFICATION";
const VERIFIED = "VERIFIED";
const REJECTED = "REJECTED";

const DONATION_TYPES = [
  "ANNADHANAM",
  "NITHYA_POOJA",
  "TEMPLE_MAINTENANCE",
  "THIRU_UTHSAVAM",
] as const;

type DonationType = (typeof DONATION_TYPES)[number];

const DONATION_TYPE_LABELS: Record<DonationType, string> = {
  ANNADHANAM: "Annadhanam",
  NITHYA_POOJA: "Nithya Pooja",
  TEMPLE_MAINTENANCE: "Temple Maintenance",
  THIRU_UTHSAVAM: "Thiru Uthsavam",
};

interface PaymentInput {
  bookingDocumentIds: string[];
  transactionId?: string;
  screenshotId?: number;
}

interface DonationInput {
  donorName: string;
  phoneNumber: string;
  email: string;
  donationType: DonationType | string;
  amount: number;
  transactionId?: string;
  screenshotId?: number;
}

interface Customer {
  id: number;
  email: string;
}

interface PaymentProofInput {
  transactionId?: string;
  screenshotId?: number;
}

const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const money = (value: unknown) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  const pdfMoney = (value: unknown) =>
  `Rs. ${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value?: string) => {
  if (!value) return "—";

  const date = new Date(`${value.slice(0, 10)}T00:00:00+05:30`);

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
};

const formatDonationType = (value?: string) => {
  if (!value) return "—";
  return (
    DONATION_TYPE_LABELS[value as DonationType] || value.replace(/_/g, " ")
  );
};

export default factories.createCoreService(PAYMENT_UID, ({ strapi }) => {
  // ------------------------------------------
  // TEMPLE & ADMIN CONFIG
  // ------------------------------------------

  const TEMPLE_NAME = "Sri Ayyappa Kshetram";
  const TEMPLE_ADDRESS =
    process.env.TEMPLE_ADDRESS?.trim() || "Sri Ayyappa Kshetram, Chennai";
  const TEMPLE_EMAIL =
    process.env.TEMPLE_EMAIL?.trim() || process.env.ADMIN_EMAIL?.trim() || "";

  const getAdminEmail = (): string => {
    return process.env.ADMIN_EMAIL?.trim() || "";
  };

  // Used ONLY inside PDF receipts
  const getLogoPath = () => path.resolve(process.cwd(), "public", "logo.jpg");

  // Clean text-only email header (NO image attachment)
  const buildEmailHeader = (title: string, color = "#791728") => {
    return `
      <div style="text-align:center;padding-bottom:16px;margin-bottom:22px;border-bottom:2px solid #B68B35;">
        <h2 style="color:${color};margin:0;font-size:20px;letter-spacing:0.5px;">
          ${escapeHtml(title)}
        </h2>
        <p style="color:#666;font-size:12px;margin:4px 0 0 0;">
          ${escapeHtml(TEMPLE_NAME)}
        </p>
      </div>
    `;
  };

  // ------------------------------------------
  // SHARED EMAIL SENDER (NO LOGO ATTACHMENT)
  // ------------------------------------------

  const sendRawEmail = async ({
    to,
    subject,
    text,
    html,
    attachments,
    logPrefix = "[EMAIL]",
  }: {
    to: string;
    subject: string;
    text: string;
    html: string;
    attachments?: any[];
    logPrefix?: string;
  }) => {
    if (!to) {
      throw new Error("Recipient email is missing.");
    }

    const result = await strapi
      .plugin("email")
      .service("email")
      .send({
        to,
        subject,
        text,
        html,
        ...(attachments?.length ? { attachments } : {}),
      });

    strapi.log.info(`${logPrefix} Email sent: ${to}`);
    return result;
  };

  // ------------------------------------------
  // SEND CUSTOMER EMAIL
  // ------------------------------------------

  const sendEmail = async ({
    customerEmail,
    subject,
    text,
    html,
    attachments,
  }: {
    customerEmail: string;
    subject: string;
    text: string;
    html: string;
    attachments?: any[];
  }) => {
    if (!customerEmail) {
      throw new Error("Customer email is missing.");
    }

    try {
      return await sendRawEmail({
        to: customerEmail,
        subject,
        text,
        html,
        attachments,
        logPrefix: "[PAYMENT EMAIL]",
      });
    } catch (error: any) {
      strapi.log.error(
        `[PAYMENT EMAIL] Customer email failed: ${error?.message || error}`,
      );
      throw error;
    }
  };

  // ------------------------------------------
  // SEND ADMIN NEW BOOKING EMAIL
  // ------------------------------------------

  const sendAdminBookingEmail = async ({
    payment,
    customer,
    bookings,
  }: {
    payment: any;
    customer: any;
    bookings: any[];
  }) => {
    const admin = getAdminEmail();

    if (!admin) {
      strapi.log.error("[ADMIN BOOKING EMAIL] ADMIN_EMAIL is missing in .env");
      return false;
    }

    const bookingText = buildBookingText(bookings);
    const bookingHtml = buildBookingRows(bookings);

    const subject = `NEW BOOKING RECEIVED - ${payment.paymentNumber} | Sri Ayyappa Kshetram`;

    const text = `
NEW BOOKING RECEIVED
SRI AYYAPPA KSHETRAM

A new booking has been received with payment proof.

----------------------------------------
CUSTOMER DETAILS
----------------------------------------

Customer Name: ${customer?.fullName || "Devotee"}
Customer Phone: ${customer?.phoneNumber || "Not provided"}
Customer Email: ${customer?.email || payment.customerEmail}
Customer ID: ${payment.customerId}

----------------------------------------
PAYMENT DETAILS
----------------------------------------

Payment Number: ${payment.paymentNumber}
Amount: ${money(payment.amount)}
Transaction ID: ${payment.transactionId || "Not provided"}
Payment Status: PENDING VERIFICATION

Payment Screenshot: ${
      payment.paymentScreenshot
        ? "Uploaded - Please view it in the Strapi Payment entry."
        : "Not uploaded"
    }

----------------------------------------
BOOKING DETAILS
----------------------------------------

${bookingText}

----------------------------------------

Please log in to the Sri Ayyappa Kshetram admin panel.

Review the payment proof and verify the booking.

Sri Ayyappa Kshetram
`;

    const html = `
<div style="font-family:Arial,sans-serif;background:#f4f4f4;padding:24px">
  <div style="max-width:700px;margin:auto;background:#fff;padding:28px;border-radius:10px">
    ${buildEmailHeader("NEW BOOKING RECEIVED", "#791728")}

    <p>
      A new devotee booking has been received with payment proof.
      Please review the details below.
    </p>

    <h3 style="color:#791728;margin-top:25px">Customer Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Customer Name</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(customer?.fullName || "Devotee")}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Phone Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(customer?.phoneNumber || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Email</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(customer?.email || payment.customerEmail)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Customer ID</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.customerId)}</td>
      </tr>
    </table>

    <h3 style="color:#791728;margin-top:25px">Booking Details</h3>
    ${bookingHtml}

    <h3 style="color:#791728;margin-top:25px">Payment Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(payment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(payment.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.transactionId || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Status</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b style="color:#b7791f">PENDING VERIFICATION</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Screenshot</td>
        <td style="padding:10px;border-bottom:1px solid #eee">
          ${
            payment.paymentScreenshot
              ? '<b style="color:#278348">Uploaded - Available in Strapi</b>'
              : "Not uploaded"
          }
        </td>
      </tr>
    </table>

    <div style="margin-top:25px;padding:16px;background:#fff8e8;border-left:4px solid #b68b35">
      <b>Admin Action Required</b>
      <p style="margin-bottom:0">
        Please open the Strapi admin panel, inspect the payment proof
        and verify the payment.
      </p>
    </div>

    <p style="margin-top:25px">Sri Ayyappa Kshetram</p>
  </div>
</div>`;

    try {
      await sendRawEmail({
        to: admin,
        subject,
        text,
        html,
        logPrefix: "[ADMIN BOOKING EMAIL]",
      });
      return true;
    } catch (error: any) {
      strapi.log.error(
        `[ADMIN BOOKING EMAIL] Failed: ${error?.message || error}`,
      );
      return false;
    }
  };

  // ------------------------------------------
  // DONATION EMAIL HELPERS
  // ------------------------------------------

  const sendDonationReceivedEmail = async ({
    donation,
    payment,
  }: {
    donation: any;
    payment: any;
  }) => {
    const purpose = formatDonationType(donation.donationType);
    const subject = `Donation Payment Proof Submitted - ${donation.donationNumber} | Sri Ayyappa Kshetram`;

    const text = `
Hello ${donation.donorName || "Devotee"},

Thank you for your generous donation to Sri Ayyappa Kshetram.
Your payment proof has been received and is awaiting verification.

Donation Number: ${donation.donationNumber}
Payment Number: ${payment.paymentNumber}
Donation Purpose: ${purpose}
Amount: ${money(donation.amount)}
Transaction ID: ${payment.transactionId || "Not provided"}
Status: PENDING VERIFICATION

You will receive your official donation receipt once verified by our temple office.

Swamiye Saranam Ayyappa,
Sri Ayyappa Kshetram
`;

    const html = `
<div style="font-family:Arial,sans-serif;background:#f6f6f6;padding:24px">
  <div style="max-width:650px;margin:auto;background:#fff;padding:26px;border-radius:10px">
    ${buildEmailHeader("Donation Payment Proof Submitted", "#791728")}

    <p>Hello ${escapeHtml(donation.donorName || "Devotee")},</p>

    <p>
      Thank you for your generous contribution to Sri Ayyappa Kshetram.
      Your donation payment proof has been received and is awaiting verification.
    </p>

    <table style="width:100%;border-collapse:collapse;margin-top:16px">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donationNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(payment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Purpose</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(purpose)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(donation.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.transactionId || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Status</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b style="color:#b7791f">PENDING VERIFICATION</b></td>
      </tr>
    </table>

    <p style="margin-top:20px">
      Your official donation confirmation and PDF receipt will be sent after verification.
    </p>

    <p>Swamiye Saranam Ayyappa,<br/>Sri Ayyappa Kshetram</p>
  </div>
</div>`;

    try {
      await sendRawEmail({
        to: donation.email,
        subject,
        text,
        html,
        logPrefix: "[DONATION EMAIL]",
      });
      return true;
    } catch (error: any) {
      strapi.log.error(
        `[DONATION EMAIL] Donor received email failed: ${error?.message || error}`,
      );
      return false;
    }
  };

  const sendAdminDonationEmail = async ({
    donation,
    payment,
  }: {
    donation: any;
    payment: any;
  }) => {
    const admin = getAdminEmail();

    if (!admin) {
      strapi.log.error("[ADMIN DONATION EMAIL] ADMIN_EMAIL is missing in .env");
      return false;
    }

    const purpose = formatDonationType(donation.donationType);
    const subject = `NEW DONATION RECEIVED - ${donation.donationNumber} | Sri Ayyappa Kshetram`;

    const text = `
NEW DONATION RECEIVED
SRI AYYAPPA KSHETRAM

A new guest donation has been received with payment proof.

----------------------------------------
DONOR DETAILS
----------------------------------------

Donor Name: ${donation.donorName}
Phone Number: ${donation.phoneNumber}
Email: ${donation.email}

----------------------------------------
DONATION & PAYMENT DETAILS
----------------------------------------

Donation Number: ${donation.donationNumber}
Payment Number: ${payment.paymentNumber}
Donation Purpose: ${purpose}
Amount: ${money(donation.amount)}
Transaction ID: ${payment.transactionId || "Not provided"}
Payment Status: PENDING VERIFICATION
Payment Screenshot: ${
      payment.paymentScreenshot
        ? "Uploaded - Please view it in the Strapi Payment entry."
        : "Not uploaded"
    }

----------------------------------------

Please log in to the Sri Ayyappa Kshetram admin panel to review and verify this donation.

Sri Ayyappa Kshetram
`;

    const html = `
<div style="font-family:Arial,sans-serif;background:#f4f4f4;padding:24px">
  <div style="max-width:700px;margin:auto;background:#fff;padding:28px;border-radius:10px">
    ${buildEmailHeader("NEW DONATION RECEIVED", "#791728")}

    <p>A new guest donation has been submitted with payment proof. Please review the details below.</p>

    <h3 style="color:#791728;margin-top:24px">Donor Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donor Name</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donorName)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Phone Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(donation.phoneNumber)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Email</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(donation.email)}</td>
      </tr>
    </table>

    <h3 style="color:#791728;margin-top:24px">Donation &amp; Payment Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donationNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(payment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Purpose</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(purpose)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(donation.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.transactionId || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Status</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b style="color:#b7791f">PENDING VERIFICATION</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Screenshot</td>
        <td style="padding:10px;border-bottom:1px solid #eee">
          ${
            payment.paymentScreenshot
              ? '<b style="color:#278348">Uploaded - Available in Strapi</b>'
              : "Not uploaded"
          }
        </td>
      </tr>
    </table>

    <div style="margin-top:24px;padding:16px;background:#fff8e8;border-left:4px solid #b68b35">
      <b>Admin Action Required</b>
      <p style="margin-bottom:0">
        Please open the Strapi admin panel, inspect the payment proof and verify the donation payment.
      </p>
    </div>

    <p style="margin-top:24px">Sri Ayyappa Kshetram</p>
  </div>
</div>`;

    try {
      await sendRawEmail({
        to: admin,
        subject,
        text,
        html,
        logPrefix: "[ADMIN DONATION EMAIL]",
      });
      return true;
    } catch (error: any) {
      strapi.log.error(
        `[ADMIN DONATION EMAIL] Failed: ${error?.message || error}`,
      );
      return false;
    }
  };

  const sendDonationConfirmationEmail = async ({
    donation,
    payment,
    receipt,
    verifiedAt,
  }: {
    donation: any;
    payment: any;
    receipt: Buffer;
    verifiedAt: string;
  }) => {
    const purpose = formatDonationType(donation.donationType);
    const verifiedAtFormatted = new Date(verifiedAt).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
    });

    const subject = `Donation Confirmed & Receipt - ${donation.donationNumber} | Sri Ayyappa Kshetram`;

    const text = `
Hello ${donation.donorName || "Devotee"},

Your donation payment has been verified successfully. Thank you for your generous support to Sri Ayyappa Kshetram.

Donation Number: ${donation.donationNumber}
Payment Number: ${payment.paymentNumber}
Donation Purpose: ${purpose}
Amount: ${money(donation.amount)}
Transaction ID: ${payment.transactionId || "Not provided"}
Verification Date: ${verifiedAtFormatted}
Status: VERIFIED

Your official PDF donation receipt is attached to this email.

Swamiye Saranam Ayyappa,
Sri Ayyappa Kshetram
`;

    const html = `
<div style="font-family:Arial,sans-serif;background:#f6f6f6;padding:24px">
  <div style="max-width:650px;margin:auto;background:#fff;padding:26px;border-radius:10px">
    ${buildEmailHeader("Donation Verified Successfully", "#278348")}

    <p>Hello ${escapeHtml(donation.donorName || "Devotee")},</p>

    <p>
      Your donation to Sri Ayyappa Kshetram has been verified.
      Thank you for your devotion and generous contribution.
    </p>

    <table style="width:100%;border-collapse:collapse;margin-top:16px">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donationNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(payment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Purpose</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(purpose)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(donation.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.transactionId || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Verification Date</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(verifiedAtFormatted)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Status</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b style="color:#278348">VERIFIED</b></td>
      </tr>
    </table>

    <p style="margin-top:20px">
      Your official PDF donation receipt is attached to this email.
    </p>

    <p>Swamiye Saranam Ayyappa,<br/>Sri Ayyappa Kshetram</p>
  </div>
</div>`;

    try {
      await sendRawEmail({
        to: donation.email,
        subject,
        text,
        html,
        attachments: [
          {
            filename: `${donation.donationNumber}-receipt.pdf`,
            content: receipt,
            contentType: "application/pdf",
          },
        ],
        logPrefix: "[DONATION VERIFY]",
      });
      return true;
    } catch (error: any) {
      strapi.log.error(
        `[DONATION VERIFY] Donor confirmation email failed: ${error?.message || error}`,
      );
      return false;
    }
  };

  const sendAdminDonationVerifiedEmail = async ({
    donation,
    payment,
    receipt,
    verifiedAt,
    adminRemarks,
  }: {
    donation: any;
    payment: any;
    receipt: Buffer;
    verifiedAt: string;
    adminRemarks?: string | null;
  }) => {
    const admin = getAdminEmail();

    if (!admin) {
      strapi.log.error("[DONATION VERIFY] ADMIN_EMAIL is missing in .env");
      return false;
    }

    const purpose = formatDonationType(donation.donationType);
    const verifiedAtFormatted = new Date(verifiedAt).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
    });

    const subject = `DONATION VERIFIED - ${donation.donationNumber} | Sri Ayyappa Kshetram`;

    const text = `
DONATION VERIFIED SUCCESSFULLY
SRI AYYAPPA KSHETRAM

A donation payment has been verified successfully.

DONOR DETAILS
-------------
Donor Name: ${donation.donorName || "Devotee"}
Phone Number: ${donation.phoneNumber || "Not provided"}
Email: ${donation.email}

DONATION & PAYMENT DETAILS
--------------------------
Donation Number: ${donation.donationNumber}
Payment Number: ${payment.paymentNumber}
Donation Purpose: ${purpose}
Amount: ${money(donation.amount)}
Transaction ID / UTR: ${payment.transactionId || "Not provided"}
Payment Status: VERIFIED
Verification Date: ${verifiedAtFormatted}

Admin Remarks: ${adminRemarks?.trim() || "None"}

The official PDF donation receipt is attached.

Sri Ayyappa Kshetram
`;

    const html = `
<div style="font-family:Arial,sans-serif;background:#f4f4f4;padding:24px">
  <div style="max-width:700px;margin:auto;background:#fff;padding:28px;border-radius:10px">
    ${buildEmailHeader("Donation Verified Successfully", "#278348")}

    <p>A donation payment has been verified and confirmed.</p>

    <h3 style="color:#791728;margin-top:24px">Donor Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donor Name</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donorName || "Devotee")}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Phone Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(donation.phoneNumber || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Email</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(donation.email)}</td>
      </tr>
    </table>

    <h3 style="color:#791728;margin-top:24px">Donation &amp; Payment Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donationNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(payment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Purpose</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(purpose)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(donation.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.transactionId || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Status</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b style="color:#278348">VERIFIED</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Verification Date</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(verifiedAtFormatted)}</td>
      </tr>
    </table>

    <p style="margin-top:20px">
      <b>Admin Remarks:</b> ${escapeHtml(adminRemarks?.trim() || "None")}
    </p>

    <p>The official PDF donation receipt is attached.</p>

    <p>Sri Ayyappa Kshetram</p>
  </div>
</div>`;

    try {
      await sendRawEmail({
        to: admin,
        subject,
        text,
        html,
        attachments: [
          {
            filename: `${donation.donationNumber}-receipt.pdf`,
            content: receipt,
            contentType: "application/pdf",
          },
        ],
        logPrefix: "[DONATION VERIFY ADMIN]",
      });
      return true;
    } catch (error: any) {
      strapi.log.error(
        `[DONATION VERIFY] Admin confirmation email failed: ${error?.message || error}`,
      );
      return false;
    }
  };

  const sendDonationRejectionEmail = async ({
    donation,
    payment,
    adminRemarks,
  }: {
    donation: any;
    payment: any;
    adminRemarks: string;
  }) => {
    const purpose = formatDonationType(donation.donationType);
    const reason = adminRemarks.trim();
    const subject = `Donation Payment Verification Update - ${donation.donationNumber} | Sri Ayyappa Kshetram`;

    const text = `
Hello ${donation.donorName || "Devotee"},

We could not verify your donation payment proof.

Donation Number: ${donation.donationNumber}
Payment Number: ${payment.paymentNumber}
Donation Purpose: ${purpose}
Amount: ${money(donation.amount)}
Transaction ID: ${payment.transactionId || "Not provided"}

Rejection Reason:
${reason}

Please contact the temple office or resubmit your donation with valid payment proof.

Sri Ayyappa Kshetram
`;

    const html = `
<div style="font-family:Arial,sans-serif;background:#f6f6f6;padding:24px">
  <div style="max-width:650px;margin:auto;background:#fff;padding:26px;border-radius:10px">
    ${buildEmailHeader("Donation Payment Could Not Be Verified", "#b42318")}

    <p>Hello ${escapeHtml(donation.donorName || "Devotee")},</p>

    <p>We could not verify your donation payment proof.</p>

    <table style="width:100%;border-collapse:collapse;margin-top:16px">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donationNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(payment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Purpose</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(purpose)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(donation.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.transactionId || "Not provided")}</td>
      </tr>
    </table>

    <div style="margin-top:20px;padding:14px;background:#fff3f1;border-left:4px solid #b42318">
      <b>Rejection Reason</b>
      <p style="margin-bottom:0">${escapeHtml(reason)}</p>
    </div>

    <p style="margin-top:20px">
      Please contact the temple office or submit a new donation with valid payment proof.
    </p>

    <p>Sri Ayyappa Kshetram</p>
  </div>
</div>`;

    try {
      await sendRawEmail({
        to: donation.email,
        subject,
        text,
        html,
        logPrefix: "[DONATION REJECT]",
      });
      return true;
    } catch (error: any) {
      strapi.log.error(
        `[DONATION REJECT] Donor rejection email failed: ${error?.message || error}`,
      );
      return false;
    }
  };

  const sendAdminDonationRejectedEmail = async ({
    donation,
    payment,
    adminRemarks,
  }: {
    donation: any;
    payment: any;
    adminRemarks: string;
  }) => {
    const admin = getAdminEmail();

    if (!admin) {
      strapi.log.error("[DONATION REJECT] ADMIN_EMAIL is missing in .env");
      return false;
    }

    const purpose = formatDonationType(donation.donationType);
    const reason = adminRemarks.trim();
    const subject = `DONATION REJECTED - ${donation.donationNumber} | Sri Ayyappa Kshetram`;

    const text = `
DONATION PAYMENT REJECTED
SRI AYYAPPA KSHETRAM

A donation payment has been rejected.

DONOR DETAILS
-------------
Donor Name: ${donation.donorName || "Devotee"}
Phone Number: ${donation.phoneNumber || "Not provided"}
Email: ${donation.email}

DONATION & PAYMENT DETAILS
--------------------------
Donation Number: ${donation.donationNumber}
Payment Number: ${payment.paymentNumber}
Donation Purpose: ${purpose}
Amount: ${money(donation.amount)}
Transaction ID / UTR: ${payment.transactionId || "Not provided"}
Payment Status: REJECTED

Rejection Reason:
${reason}

Sri Ayyappa Kshetram
`;

    const html = `
<div style="font-family:Arial,sans-serif;background:#f4f4f4;padding:24px">
  <div style="max-width:700px;margin:auto;background:#fff;padding:28px;border-radius:10px">
    ${buildEmailHeader("Donation Payment Rejected", "#b42318")}

    <p>A donation payment has been marked as rejected.</p>

    <h3 style="color:#791728;margin-top:24px">Donor Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donor Name</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donorName || "Devotee")}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Phone Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(donation.phoneNumber || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Email</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(donation.email)}</td>
      </tr>
    </table>

    <h3 style="color:#791728;margin-top:24px">Donation &amp; Payment Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(donation.donationNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(payment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Donation Purpose</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(purpose)}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(donation.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.transactionId || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Status</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b style="color:#b42318">REJECTED</b></td>
      </tr>
    </table>

    <div style="margin-top:20px;padding:14px;background:#fff3f1;border-left:4px solid #b42318">
      <b>Rejection Reason</b>
      <p style="margin-bottom:0">${escapeHtml(reason)}</p>
    </div>

    <p style="margin-top:24px">Sri Ayyappa Kshetram</p>
  </div>
</div>`;

    try {
      await sendRawEmail({
        to: admin,
        subject,
        text,
        html,
        logPrefix: "[DONATION REJECT ADMIN]",
      });
      return true;
    } catch (error: any) {
      strapi.log.error(
        `[DONATION REJECT] Admin rejection email failed: ${error?.message || error}`,
      );
      return false;
    }
  };

  // ------------------------------------------
  // GET BOOKING DETAILS
  // ------------------------------------------

  const getBookingDetails = async (documentId: string) => {
    return strapi.documents(BOOKING_UID).findOne({
      documentId,
      populate: {
        items: {
          populate: {
            offering: true,
            nakshatra: true,
          },
        },
      },
    });
  };

  // ------------------------------------------
  // GET PAYMENT WITH BOOKINGS
  // ------------------------------------------

  const getPaymentWithBookings = async (documentId: string) => {
    const payment = await strapi.documents(PAYMENT_UID).findOne({
      documentId,
      populate: {
        paymentScreenshot: true,
        donation: {
          fields: [
            "documentId",
            "donationNumber",
            "donorName",
            "phoneNumber",
            "email",
            "donationType",
            "amount",
            "paymentStatus",
            "verifiedAt",
            "adminRemarks",
          ],
        },
        bookings: {
          fields: [
            "documentId",
            "bookingNumber",
            "bookingDate",
            "bookingStatus",
            "devoteeName",
            "devoteePhone",
            "totalAmount",
          ],
        },
      },
    });

    if (!payment) {
      throw new Error("Payment not found.");
    }

    const bookings = await Promise.all(
      (payment.bookings || []).map((booking: any) =>
        getBookingDetails(booking.documentId),
      ),
    );

    return {
      payment,
      bookings,
    };
  };

  // ------------------------------------------
  // BUILD BOOKING HTML
  // ------------------------------------------

  const buildBookingRows = (bookings: any[]) =>
    bookings
      .map((booking: any, index: number) => {
        const items = booking?.items || [];

        const itemRows = items
          .map((item: any) => {
            const offering = escapeHtml(
              item.offeringName || item.offering?.name || "Pooja",
            );

            const nakshatra = escapeHtml(item.nakshatra?.name || "—");

            return `
            <tr>
              <td style="padding:10px;border-bottom:1px solid #eee">
                ${offering}
                <br/>
                <small style="color:#777">
                  Nakshatra: ${nakshatra}
                </small>
              </td>
              <td style="padding:10px;text-align:right;border-bottom:1px solid #eee">
                ${money(item.lineTotal)}
              </td>
            </tr>
          `;
          })
          .join("");

        return `
        <div style="margin-bottom:24px;padding:18px;background:#fafafa;border-radius:8px">
          <h3 style="color:#791728">
            Booking ${index + 1} - ${escapeHtml(booking.bookingNumber)}
          </h3>
          <p>
            <strong>Booking Date:</strong>
            ${escapeHtml(formatDate(booking.bookingDate))}
          </p>
          <div style="padding:15px;background:#fff;border:1px solid #eee;border-radius:8px">
            <h4 style="color:#791728;margin-top:0">Devotee Contact Details</h4>
            <p>
              <strong>Devotee Name:</strong>
              ${escapeHtml(booking.devoteeName || "Not provided")}
            </p>
            <p>
              <strong>Contact Number:</strong>
              ${escapeHtml(booking.devoteePhone || "Not provided")}
            </p>
          </div>
          <h4 style="color:#791728">Pooja Details</h4>
          <table style="width:100%;border-collapse:collapse">
            ${itemRows}
          </table>
          <p style="text-align:right">
            <strong>Booking Total: ${money(booking.totalAmount)}</strong>
          </p>
        </div>
      `;
      })
      .join("");

  // ------------------------------------------
  // BUILD BOOKING TEXT
  // ------------------------------------------

  const buildBookingText = (bookings: any[]) =>
    bookings
      .map((booking: any, index: number) => {
        const items = (booking.items || [])
          .map(
            (item: any) =>
              `- ${
                item.offeringName || item.offering?.name || "Pooja"
              } | Nakshatra: ${
                item.nakshatra?.name || "—"
              } | ${money(item.lineTotal)}`,
          )
          .join("\n");

        return `
BOOKING ${index + 1}
------------------------------
Booking Number: ${booking.bookingNumber}
Booking Date: ${formatDate(booking.bookingDate)}

DEVOTEE DETAILS
Name: ${booking.devoteeName || "Not provided"}
Contact Number: ${booking.devoteePhone || "Not provided"}

POOJA DETAILS
${items}

Booking Total: ${money(booking.totalAmount)}
`;
      })
      .join("\n");

  // ------------------------------------------
  // GENERATE PDF RECEIPT (BOOKINGS - WITH LOGO)
  // ------------------------------------------

  const generateReceipt = async (
    payment: any,
    customer: any,
    bookings: any[],
  ): Promise<Buffer> => {
    const logoPath = getLogoPath();
    const hasLogo = fs.existsSync(logoPath);
    const status = String(payment.paymentStatus || VERIFIED);

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: "A4",
        margin: 45,
        bufferPages: true,
        info: {
          Title: `Payment Receipt ${payment.paymentNumber}`,
          Author: TEMPLE_NAME,
        },
      });

      const chunks: Buffer[] = [];

      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      const burgundy = "#791728";
      const gold = "#B68B35";

      if (hasLogo) {
        doc.image(logoPath, 45, 35, {
          fit: [75, 65],
          align: "center",
        });
      }

      doc
        .fillColor(burgundy)
        .font("Helvetica-Bold")
        .fontSize(19)
        .text("SRI AYYAPPA KSHETRAM", 130, 38);

      doc
        .fillColor("#555555")
        .font("Helvetica")
        .fontSize(9)
        .text(TEMPLE_ADDRESS, 130, 61, { width: 410 });

      if (TEMPLE_EMAIL) {
        doc
          .fillColor("#555555")
          .font("Helvetica")
          .fontSize(9)
          .text(`Email: ${TEMPLE_EMAIL}`, 130, 74, { width: 410 });
      }

      doc
        .fillColor("#666666")
        .font("Helvetica-Bold")
        .fontSize(10)
        .text("OFFICIAL PAYMENT RECEIPT", 130, 90);

      doc.moveDown(4);

      doc
        .moveTo(45, 114)
        .lineTo(550, 114)
        .strokeColor(gold)
        .lineWidth(2)
        .stroke();

      doc.moveDown(2);

      doc
        .fillColor(burgundy)
        .font("Helvetica-Bold")
        .fontSize(17)
        .text("PAYMENT RECEIPT", { align: "center" });

      doc.moveDown();

      const detail = (label: string, value: unknown) => {
        if (doc.y > 735) {
          doc.addPage();
        }

        doc
          .fillColor("#333333")
          .font("Helvetica-Bold")
          .fontSize(9)
          .text(`${label}: `, { continued: true });

        doc.font("Helvetica").text(String(value ?? "—"));
      };

      detail("Receipt Number", payment.paymentNumber);
      detail("Payment Number", payment.paymentNumber);
      detail("Customer Name", customer?.fullName || "Devotee");
      detail("Email", customer?.email);
      detail("Phone", customer?.phoneNumber);
      detail("Transaction / UTR", payment.transactionId || "Not provided");
      detail("Payment Status", status);
      detail(
        "Verification Date",
        new Date(payment.verifiedAt || Date.now()).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
      );

      doc.moveDown();

      doc
        .fillColor(burgundy)
        .font("Helvetica-Bold")
        .fontSize(12)
        .text("BOOKING DETAILS");

      doc.moveDown(0.5);

      bookings.forEach((booking: any, index: number) => {
        if (doc.y > 690) {
          doc.addPage();
        }

        doc
          .fillColor(gold)
          .font("Helvetica-Bold")
          .fontSize(11)
          .text(`Booking ${index + 1}`);

        doc.moveDown(0.3);

        detail("Booking Number", booking.bookingNumber);
        detail("Booking Date", formatDate(booking.bookingDate));
        detail("Devotee Name", booking.devoteeName);
        detail("Devotee Phone", booking.devoteePhone || "—");

        (booking.items || []).forEach((item: any, itemIndex: number) => {
          if (doc.y > 730) {
            doc.addPage();
          }

          const offering = item.offeringName || item.offering?.name || "Pooja";
          const nakshatra = item.nakshatra?.name || "—";

          doc
            .fillColor("#333333")
            .font("Helvetica")
            .fontSize(9)
            .text(
              `${itemIndex + 1}. ${offering} | Nakshatra: ${nakshatra} | ${pdfMoney(item.lineTotal)}`,
            );
        });

        doc.moveDown(0.5);
        detail("Booking Total", pdfMoney(booking.totalAmount));
        doc.moveDown();
      });

      if (doc.y > 700) {
        doc.addPage();
      }

      doc
        .moveTo(45, doc.y + 5)
        .lineTo(550, doc.y + 5)
        .strokeColor(gold)
        .stroke();

      doc.moveDown(1.5);

      doc
        .fillColor(burgundy)
        .font("Helvetica-Bold")
        .fontSize(16)
        .text(`TOTAL PAID: ${pdfMoney(payment.amount)}`, { align: "right" });

      doc.moveDown(2);

      doc
        .fillColor("#555555")
        .font("Helvetica")
        .fontSize(9)
         

      doc.moveDown(0.5);

      doc.text("Thank you for choosing Sri Ayyappa Kshetram.", {
        align: "center",
      });

      doc.end();
    });
  };

  // ------------------------------------------
  // GENERATE DONATION PDF RECEIPT (WITH LOGO)
  // ------------------------------------------

  const generateDonationReceipt = async (
    donation: any,
    payment: any,
  ): Promise<Buffer> => {
    const logoPath = getLogoPath();
    const hasLogo = fs.existsSync(logoPath);
    const status = String(
      payment.paymentStatus || donation.paymentStatus || VERIFIED,
    );

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: "A4",
        margin: 45,
        bufferPages: true,
        info: {
          Title: `Donation Receipt ${donation.donationNumber}`,
          Author: TEMPLE_NAME,
        },
      });

      const chunks: Buffer[] = [];

      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      const burgundy = "#791728";
      const gold = "#B68B35";

      if (hasLogo) {
        doc.image(logoPath, 45, 35, {
          fit: [75, 65],
          align: "center",
        });
      }

      doc
        .fillColor(burgundy)
        .font("Helvetica-Bold")
        .fontSize(19)
        .text("SRI AYYAPPA KSHETRAM", 130, 38);

      doc
        .fillColor("#555555")
        .font("Helvetica")
        .fontSize(9)
        .text(TEMPLE_ADDRESS, 130, 61, { width: 410 });

      if (TEMPLE_EMAIL) {
        doc
          .fillColor("#555555")
          .font("Helvetica")
          .fontSize(9)
          .text(`Email: ${TEMPLE_EMAIL}`, 130, 74, { width: 410 });
      }

      doc
        .fillColor("#666666")
        .font("Helvetica-Bold")
        .fontSize(10)
        .text("OFFICIAL DONATION RECEIPT", 130, 90);

      doc.moveDown(4);

      doc
        .moveTo(45, 114)
        .lineTo(550, 114)
        .strokeColor(gold)
        .lineWidth(2)
        .stroke();

      doc.moveDown(2);

      doc
        .fillColor(burgundy)
        .font("Helvetica-Bold")
        .fontSize(17)
        .text("DONATION RECEIPT", { align: "center" });

      doc.moveDown(1.5);

      const detail = (label: string, value: unknown) => {
        if (doc.y > 735) {
          doc.addPage();
        }

        doc
          .fillColor("#333333")
          .font("Helvetica-Bold")
          .fontSize(10)
          .text(`${label}: `, { continued: true });

        doc.font("Helvetica").text(String(value ?? "—"));
        doc.moveDown(0.35);
      };

      detail("Donation Number", donation.donationNumber);
      detail("Payment Number", payment.paymentNumber);
      detail("Donor Name", donation.donorName);
      detail("Phone Number", donation.phoneNumber);
      detail("Email", donation.email);
      detail("Donation Purpose", formatDonationType(donation.donationType));
      detail("Amount", pdfMoney(donation.amount ?? payment.amount));
      detail("Transaction ID / UTR", payment.transactionId || "Not provided");
      detail("Payment Status", status);
      detail(
        "Verification Date",
        new Date(
          payment.verifiedAt || donation.verifiedAt || Date.now(),
        ).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
      );

      doc.moveDown(1.5);

      doc
        .moveTo(45, doc.y + 5)
        .lineTo(550, doc.y + 5)
        .strokeColor(gold)
        .stroke();

      doc.moveDown(1.5);

      doc
        .fillColor(burgundy)
        .font("Helvetica-Bold")
        .fontSize(16)
        .text(`TOTAL DONATED: ${pdfMoney(donation.amount ?? payment.amount)}`, {
          align: "right",
        });

      doc.moveDown(2.5);

      doc
        .fillColor("#555555")
        .font("Helvetica")
        .fontSize(9)
        // .text(
        //   "This is a computer-generated donation receipt issued by Sri Ayyappa Kshetram.",
        //   { align: "center" },
        // );

      doc.moveDown(0.5);

      doc.text(
        "Thank you for your generous contribution. Swamiye Saranam Ayyappa.",
        { align: "center" },
      );

      doc.end();
    });
  };

  return {
    // ==========================================
    // CUSTOMER: SUBMIT PAYMENT PROOF
    // ==========================================

    async submitPayment(input: PaymentInput, customer: Customer) {
      const bookingDocumentIds = [
        ...new Set(
          (input.bookingDocumentIds || [])
            .map((id) => String(id).trim())
            .filter(Boolean),
        ),
      ];

      const transactionId = input.transactionId?.trim() || "";
      const screenshotId = input.screenshotId;

      if (!customer?.id || !customer?.email) {
        throw new Error("Customer authentication is required.");
      }

      if (!bookingDocumentIds.length) {
        throw new Error("Please provide at least one booking.");
      }

      if (!transactionId && !screenshotId) {
        throw new Error("UPI transaction ID or screenshot is required.");
      }

      const bookings = await strapi.documents(BOOKING_UID).findMany({
        filters: {
          documentId: { $in: bookingDocumentIds },
          customerId: customer.id,
        },
        fields: [
          "documentId",
          "bookingNumber",
          "bookingDate",
          "totalAmount",
          "bookingStatus",
          "devoteeName",
          "devoteePhone",
        ],
      });

      if (bookings.length !== bookingDocumentIds.length) {
        throw new Error("Invalid booking or booking ownership.");
      }

      if (bookings.some((b: any) => b.bookingStatus !== "PENDING")) {
        throw new Error("All bookings must be pending.");
      }

      const totalAmount = bookings.reduce(
        (sum: number, b: any) => sum + Number(b.totalAmount || 0),
        0,
      );

      if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
        throw new Error("Invalid payment amount.");
      }

      const devoteeNames = [
        ...new Set(
          bookings
            .map((booking: any) => booking.devoteeName?.trim())
            .filter(Boolean),
        ),
      ].join(", ");

      const devoteePhones = [
        ...new Set(
          bookings
            .map((booking: any) => booking.devoteePhone?.trim())
            .filter(Boolean),
        ),
      ].join(", ");

      const existingPayments = await strapi.documents(PAYMENT_UID).findMany({
        filters: {
          paymentStatus: { $in: [PENDING, VERIFIED] },
          bookings: {
            documentId: { $in: bookingDocumentIds },
          },
        },
        populate: {
          bookings: { fields: ["documentId"] },
        },
      });

      const duplicate = existingPayments.some((payment: any) => {
        const ids = (payment.bookings || []).map(
          (booking: any) => booking.documentId,
        );
        return bookingDocumentIds.some((id) => ids.includes(id));
      });

      if (duplicate) {
        throw new Error("Payment already submitted for these bookings.");
      }

      const paymentNumber = `SAK-PAY-${Date.now()}-${Math.floor(
        1000 + Math.random() * 9000,
      )}`;

      const payment = await strapi.documents(PAYMENT_UID).create({
        data: {
          paymentNumber,
          amount: totalAmount,
          transactionId: transactionId || null,
          paymentScreenshot: screenshotId || null,
          paymentStatus: PENDING,
          customerId: customer.id,
          customerEmail: customer.email,
          devoteeName: devoteeNames || null,
          devoteePhone: devoteePhones || null,
          bookings: { connect: bookingDocumentIds },
        },
      });

      const customerRecord = await strapi.db.query(CUSTOMER_UID).findOne({
        where: { id: customer.id },
      });

      const detailedBookings = await Promise.all(
        bookingDocumentIds.map(getBookingDetails),
      );

      const bookingText = buildBookingText(detailedBookings);
      const bookingHtml = buildBookingRows(detailedBookings);

      const subject = `Payment Proof Submitted - ${paymentNumber} | Sri Ayyappa Kshetram`;

      const text = `
Hello ${customerRecord?.fullName || "Devotee"},

Your payment proof has been submitted successfully and is awaiting verification.

Payment Number: ${paymentNumber}
Amount: ${money(totalAmount)}
Transaction ID: ${transactionId || "Not provided"}
Status: PENDING VERIFICATION

${bookingText}

You will receive your final confirmation and receipt after admin verification.

Sri Ayyappa Kshetram
`;

      const html = `
<div style="font-family:Arial,sans-serif;background:#f6f6f6;padding:24px">
  <div style="max-width:650px;margin:auto;background:#fff;padding:26px;border-radius:10px">
    ${buildEmailHeader("Payment Proof Submitted", "#791728")}

    <p>Hello ${escapeHtml(customerRecord?.fullName || "Devotee")},</p>

    <p>Your payment proof has been received and is awaiting verification.</p>

    <p><b>Payment Number:</b> ${escapeHtml(paymentNumber)}</p>
    <p><b>Amount:</b> ${money(totalAmount)}</p>
    <p><b>Transaction ID:</b> ${escapeHtml(transactionId || "Not provided")}</p>
    <p><b>Status:</b> PENDING VERIFICATION</p>

    ${bookingHtml}

    <p>Your final booking confirmation and PDF receipt will be sent after verification.</p>
    <p>Sri Ayyappa Kshetram</p>
  </div>
</div>`;

      let customerEmailSent = false;

      try {
        await sendEmail({
          customerEmail: customerRecord?.email || customer.email,
          subject,
          text,
          html,
        });
        customerEmailSent = true;
      } catch (error: any) {
        strapi.log.error(
          `[PAYMENT] Customer email failed: ${error?.message || error}`,
        );
      }

      const adminEmailSent = await sendAdminBookingEmail({
        payment: {
          ...payment,
          paymentScreenshot: screenshotId ? { id: screenshotId } : null,
        },
        customer: customerRecord,
        bookings: detailedBookings,
      });

      return {
        message:
          "Payment proof submitted successfully. Verification is pending.",
        emailSent: customerEmailSent,
        adminEmailSent,
        payment: {
          documentId: payment.documentId,
          paymentNumber: payment.paymentNumber,
          amount: payment.amount,
          paymentStatus: payment.paymentStatus,
        },
      };
    },

    // ==========================================
    // GUEST: SUBMIT DONATION PAYMENT PROOF
    // ==========================================

    async submitDonation(input: DonationInput) {
      const donorName = String(input.donorName || "").trim();
      const phoneNumber = String(input.phoneNumber || "").trim();
      const email = String(input.email || "")
        .trim()
        .toLowerCase();
      const donationType = String(
        input.donationType || "",
      ).trim() as DonationType;
      const amount = Number(input.amount);
      const transactionId = input.transactionId?.trim() || "";
      const screenshotId = input.screenshotId;

      if (!donorName || !phoneNumber || !email) {
        throw new Error("Donor name, phone number and email are required.");
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error("Please provide a valid email address.");
      }

      if (!DONATION_TYPES.includes(donationType)) {
        throw new Error("Please select a valid donation purpose.");
      }

      if (!Number.isFinite(amount) || amount < 1) {
        throw new Error("Donation amount must be at least ₹1.");
      }

      if (!transactionId && !screenshotId) {
        throw new Error("UPI transaction ID or screenshot is required.");
      }

      if (transactionId) {
        const existingWithUtr = await strapi.documents(PAYMENT_UID).findMany({
          filters: {
            transactionId,
            paymentStatus: { $in: [PENDING, VERIFIED] },
          },
          fields: ["documentId"],
        });

        if (existingWithUtr.length > 0) {
          throw new Error(
            "A payment with this transaction ID has already been submitted.",
          );
        }
      }

      const timestamp = Date.now();
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const donationNumber = `SAK-DON-${timestamp}-${randomSuffix}`;
      const paymentNumber = `SAK-PAY-${timestamp}-${randomSuffix}`;

      let donation: any;
      let payment: any;

      await strapi.db.transaction(async () => {
        donation = await strapi.documents(DONATION_UID).create({
          data: {
            donationNumber,
            donorName,
            phoneNumber,
            email,
            donationType,
            amount,
            paymentStatus: PENDING,
            customerId: null,
          },
        });

        payment = await strapi.documents(PAYMENT_UID).create({
          data: {
            paymentNumber,
            amount,
            transactionId: transactionId || null,
            paymentScreenshot: screenshotId || null,
            paymentStatus: PENDING,
            customerId: null,
            customerEmail: email,
            devoteeName: donorName,
            devoteePhone: phoneNumber,
          },
        });

        donation = await strapi.documents(DONATION_UID).update({
          documentId: donation.documentId,
          data: {
            payment: { documentId: payment.documentId },
          },
        });
      });

      const donorEmailSent = await sendDonationReceivedEmail({
        donation,
        payment,
      });

      const adminEmailSent = await sendAdminDonationEmail({
        donation,
        payment: {
          ...payment,
          paymentScreenshot: screenshotId ? { id: screenshotId } : null,
        },
      });

      return {
        message:
          "Donation payment proof submitted successfully. Verification is pending.",
        emailSent: donorEmailSent,
        adminEmailSent,
        donation: {
          documentId: donation.documentId,
          donationNumber: donation.donationNumber,
          donationType: donation.donationType,
          amount: donation.amount,
          paymentStatus: donation.paymentStatus,
        },
        payment: {
          documentId: payment.documentId,
          paymentNumber: payment.paymentNumber,
          amount: payment.amount,
          paymentStatus: payment.paymentStatus,
        },
      };
    },

    // ==========================================
    // CUSTOMER: PAYMENT HISTORY
    // ==========================================

    async getCustomerPayments(customer: Customer) {
      if (!customer?.id) {
        throw new Error("Customer authentication is required.");
      }

      return strapi.documents(PAYMENT_UID).findMany({
        filters: { customerId: customer.id },
        sort: ["createdAt:desc"],
        populate: {
          paymentScreenshot: true,
          bookings: {
            fields: [
              "documentId",
              "bookingNumber",
              "bookingDate",
              "bookingStatus",
              "totalAmount",
              "devoteeName",
            ],
          },
        },
      });
    },

    // ==========================================
    // CUSTOMER: UPDATE PAYMENT PROOF
    // ==========================================

    async updatePaymentProof(
      documentId: string,
      input: PaymentProofInput,
      customer: Customer,
    ) {
      if (!documentId || !customer?.id) {
        throw new Error("Invalid payment request.");
      }

      const payment = await strapi.documents(PAYMENT_UID).findOne({
        documentId,
        populate: { paymentScreenshot: true },
      });

      if (!payment || Number(payment.customerId) !== Number(customer.id)) {
        throw new Error("Payment not found.");
      }

      if (payment.paymentStatus === VERIFIED) {
        throw new Error("Verified payments cannot be modified.");
      }

      if (![PENDING, REJECTED].includes(payment.paymentStatus as string)) {
        throw new Error("This payment cannot be modified.");
      }

      const transactionId =
        input.transactionId !== undefined
          ? input.transactionId.trim()
          : payment.transactionId || "";

      const screenshotId = input.screenshotId || undefined;

      if (!transactionId && !screenshotId && !payment.paymentScreenshot) {
        throw new Error("Transaction ID or screenshot is required.");
      }

      const data: any = {
        transactionId: transactionId || null,
      };

      if (screenshotId) {
        data.paymentScreenshot = screenshotId;
      }

      if (payment.paymentStatus === REJECTED) {
        data.paymentStatus = PENDING;
        data.adminRemarks = null;
        data.verifiedAt = null;
      }

      const updated = await strapi.documents(PAYMENT_UID).update({
        documentId,
        data,
      });

      return {
        message: "Payment proof updated successfully.",
        payment: updated,
      };
    },

    // ==========================================
    // ADMIN: LIST PAYMENTS
    // ==========================================

    async getAllPayments() {
      return strapi.documents(PAYMENT_UID).findMany({
        sort: ["createdAt:desc"],
        populate: {
          paymentScreenshot: true,
          donation: {
            fields: [
              "documentId",
              "donationNumber",
              "donorName",
              "phoneNumber",
              "email",
              "donationType",
              "amount",
              "paymentStatus",
              "verifiedAt",
              "adminRemarks",
            ],
          },
          bookings: {
            fields: [
              "documentId",
              "bookingNumber",
              "bookingDate",
              "bookingStatus",
              "totalAmount",
              "devoteeName",
            ],
          },
        },
      });
    },

    // ==========================================
    // ADMIN: VERIFY PAYMENT (PDF WITH LOGO)
    // ==========================================

    async approvePayment(documentId: string, adminRemarks?: string) {
      const { payment, bookings } = await getPaymentWithBookings(documentId);

      if (payment.paymentStatus !== PENDING) {
        throw new Error(
          `Payment is not pending. Current status: ${payment.paymentStatus}`,
        );
      }

      // ------------------------------------------
      // DONATION APPROVAL BRANCH
      // ------------------------------------------
      if (payment.donation) {
        const donation = payment.donation;

        if (payment.donation.paymentStatus !== PENDING) {
          throw new Error(
            `Donation is not pending. Current status: ${payment.donation.paymentStatus}`,
          );
        }

        if (!payment.donation.email) {
          throw new Error("Donor email not found.");
        }

        const verifiedAt = new Date().toISOString();
        const remarks = adminRemarks?.trim() || null;

        await strapi.db.transaction(async () => {
          await strapi.documents(DONATION_UID).update({
            documentId: donation.documentId,
            data: {
              paymentStatus: VERIFIED,
              verifiedAt,
              adminRemarks: remarks,
            },
          });

          await strapi.documents(PAYMENT_UID).update({
            documentId,
            data: {
              paymentStatus: VERIFIED,
              verifiedAt,
              adminRemarks: remarks,
            },
          });
        });

        const { payment: verifiedPayment } =
          await getPaymentWithBookings(documentId);

        const receipt = await generateDonationReceipt(
          verifiedPayment.donation,
          {
            ...verifiedPayment,
            paymentStatus: VERIFIED,
            verifiedAt,
          },
        );

        const emailSent = await sendDonationConfirmationEmail({
          donation: verifiedPayment.donation,
          payment: verifiedPayment,
          receipt,
          verifiedAt,
        });

        const adminEmailSent = await sendAdminDonationVerifiedEmail({
          donation: verifiedPayment.donation,
          payment: verifiedPayment,
          receipt,
          verifiedAt,
          adminRemarks: remarks,
        });

        return {
          message: "Donation payment verification completed.",
          emailSent,
          adminEmailSent,
          donation: verifiedPayment.donation,
          payment: verifiedPayment,
        };
      }

      // ------------------------------------------
      // BOOKING APPROVAL BRANCH
      // ------------------------------------------

      if (!bookings.length) {
        throw new Error("No bookings linked to this payment.");
      }

      const validBookings = bookings.filter((booking) => booking != null);

      if (validBookings.length !== bookings.length) {
        throw new Error("One or more linked bookings could not be found.");
      }

      if (validBookings.some((b: any) => b.bookingStatus !== "PENDING")) {
        throw new Error("One or more bookings are no longer pending.");
      }

      const customer = await strapi.db.query(CUSTOMER_UID).findOne({
        where: { id: payment.customerId },
      });

      if (!customer?.email) {
        throw new Error("Customer email not found.");
      }

      const verifiedAt = new Date().toISOString();

      await strapi.db.transaction(async () => {
        for (const booking of validBookings) {
          await strapi.documents(BOOKING_UID).update({
            documentId: booking.documentId,
            data: { bookingStatus: "CONFIRMED" },
          });
        }

        await strapi.documents(PAYMENT_UID).update({
          documentId,
          data: {
            paymentStatus: VERIFIED,
            verifiedAt,
            adminRemarks: adminRemarks?.trim() || null,
          },
        });
      });

      const { payment: verifiedPayment, bookings: confirmedBookings } =
        await getPaymentWithBookings(documentId);

      const receipt = await generateReceipt(
        {
          ...verifiedPayment,
          paymentStatus: VERIFIED,
          verifiedAt,
        },
        customer,
        confirmedBookings,
      );

      const subject = `Payment Verified & Booking Confirmed - ${payment.paymentNumber}`;
      const bookingText = buildBookingText(confirmedBookings);
      const bookingHtml = buildBookingRows(confirmedBookings);

      const text = `
Hello ${customer.fullName || "Devotee"},

Your payment has been verified successfully. Your bookings are confirmed.

Payment Number: ${payment.paymentNumber}
Amount: ${money(payment.amount)}
Transaction ID: ${payment.transactionId || "Not provided"}

Verification Date: ${new Date(verifiedAt).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      })}

${bookingText}

Your official PDF receipt is attached.

Sri Ayyappa Kshetram
`;

      const html = `
<div style="font-family:Arial,sans-serif;background:#f6f6f6;padding:24px">
  <div style="max-width:650px;margin:auto;background:#fff;padding:26px;border-radius:10px">
    ${buildEmailHeader("Payment Verified Successfully", "#278348")}

    <p>Hello ${escapeHtml(customer.fullName || "Devotee")},</p>

    <p>Your payment has been verified and all linked bookings are confirmed.</p>

    <p><b>Payment Number:</b> ${escapeHtml(payment.paymentNumber)}</p>
    <p><b>Amount:</b> ${money(payment.amount)}</p>
    <p><b>Transaction ID:</b> ${escapeHtml(payment.transactionId || "Not provided")}</p>
    <p><b>Status:</b> <b style="color:#278348">VERIFIED</b></p>

    ${bookingHtml}

    <p>Your official PDF receipt is attached to this email.</p>
    <p>Thank you for choosing Sri Ayyappa Kshetram.</p>
  </div>
</div>`;

      const attachments = [
        {
          filename: `${payment.paymentNumber}-receipt.pdf`,
          content: receipt,
          contentType: "application/pdf",
        },
      ];

      let customerEmailSent = false;
      let adminEmailSent = false;

      // 1. Send confirmation email to customer.
      try {
        await sendRawEmail({
          to: customer.email,
          subject,
          text,
          html,
          attachments,
          logPrefix: "[PAYMENT VERIFY]",
        });
        customerEmailSent = true;
      } catch (error: any) {
        strapi.log.error(
          `[PAYMENT VERIFY] Customer email failed: ${error?.message || error}`,
        );
      }

      // 2. Send separate email to admin.
      const adminEmail = getAdminEmail();

      if (!adminEmail) {
        strapi.log.error("[PAYMENT VERIFY] ADMIN_EMAIL is missing in .env");
      } else {
        const adminSubject = `PAYMENT VERIFIED - ${verifiedPayment.paymentNumber} | Sri Ayyappa Kshetram`;

        const adminText = `
PAYMENT VERIFIED SUCCESSFULLY
SRI AYYAPPA KSHETRAM

A customer payment has been verified successfully.

CUSTOMER DETAILS
----------------
Customer Name: ${customer.fullName || "Devotee"}
Customer Phone: ${customer.phoneNumber || "Not provided"}
Customer Email: ${customer.email}

PAYMENT DETAILS
---------------
Payment Number: ${verifiedPayment.paymentNumber}
Amount: ${money(verifiedPayment.amount)}
Transaction ID: ${verifiedPayment.transactionId || "Not provided"}
Payment Status: VERIFIED

Verification Date: ${new Date(verifiedAt).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        })}

BOOKING DETAILS
---------------
${bookingText}

Admin Remarks: ${adminRemarks?.trim() || "None"}

The official PDF payment receipt is attached.

Sri Ayyappa Kshetram
`;

        const adminHtml = `
<div style="font-family:Arial,sans-serif;background:#f4f4f4;padding:24px">
  <div style="max-width:700px;margin:auto;background:#fff;padding:28px;border-radius:10px">
    ${buildEmailHeader("Payment Verified Successfully", "#278348")}

    <p>A customer payment has been verified and the linked bookings are confirmed.</p>

    <h3 style="color:#791728">Customer Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Customer Name</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(customer.fullName || "Devotee")}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Phone</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(customer.phoneNumber || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Email</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(customer.email)}</td>
      </tr>
    </table>

    <h3 style="color:#791728">Payment Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(verifiedPayment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(verifiedPayment.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(verifiedPayment.transactionId || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Status</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b style="color:#278348">VERIFIED</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Verification Date</td>
        <td style="padding:10px;border-bottom:1px solid #eee">
          ${escapeHtml(
            new Date(verifiedAt).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            }),
          )}
        </td>
      </tr>
    </table>

    <h3 style="color:#791728">Booking Details</h3>
    ${bookingHtml}

    <p><b>Admin Remarks:</b> ${escapeHtml(adminRemarks?.trim() || "None")}</p>
    <p>The official PDF payment receipt is attached.</p>
    <p>Sri Ayyappa Kshetram</p>
  </div>
</div>`;

        try {
          await sendRawEmail({
            to: adminEmail,
            subject: adminSubject,
            text: adminText,
            html: adminHtml,
            attachments,
            logPrefix: "[PAYMENT VERIFY ADMIN]",
          });
          adminEmailSent = true;
        } catch (error: any) {
          strapi.log.error(
            `[PAYMENT VERIFY] Admin email failed: ${error?.message || error}`,
          );
        }
      }

      return {
        message: "Payment verification completed.",
        emailSent: customerEmailSent,
        adminEmailSent,
        payment: verifiedPayment,
      };
    },

    // ==========================================
    // ADMIN: REJECT PAYMENT (EMAIL ONLY, NO PDF)
    // ==========================================

    async rejectPayment(documentId: string, adminRemarks: string) {
      if (!adminRemarks?.trim()) {
        throw new Error("Rejection reason is required.");
      }

      const { payment, bookings } = await getPaymentWithBookings(documentId);

      if (payment.paymentStatus !== PENDING) {
        throw new Error(
          `Payment is not pending. Current status: ${payment.paymentStatus}`,
        );
      }

      const reason = adminRemarks.trim();

      // ------------------------------------------
      // DONATION REJECTION BRANCH
      // ------------------------------------------
      if (payment.donation) {
        const donation = payment.donation;

        if (donation.paymentStatus !== PENDING) {
          throw new Error(
            `Donation is not pending. Current status: ${donation.paymentStatus}`,
          );
        }

        if (!donation.email) {
          throw new Error("Donor email not found.");
        }

        let updatedDonation: any;
        let updatedPayment: any;

        await strapi.db.transaction(async () => {
          updatedDonation = await strapi.documents(DONATION_UID).update({
            documentId: donation.documentId,
            data: {
              paymentStatus: REJECTED,
              adminRemarks: reason,
            },
          });

          updatedPayment = await strapi.documents(PAYMENT_UID).update({
            documentId,
            data: {
              paymentStatus: REJECTED,
              adminRemarks: reason,
            },
          });
        });

        const emailSent = await sendDonationRejectionEmail({
          donation: updatedDonation,
          payment: updatedPayment,
          adminRemarks: reason,
        });

        const adminEmailSent = await sendAdminDonationRejectedEmail({
          donation: updatedDonation,
          payment: updatedPayment,
          adminRemarks: reason,
        });

        return {
          message: emailSent
            ? "Donation payment rejected and notification emails sent."
            : "Donation payment rejected, but notification email could not be sent. Check Strapi logs.",
          emailSent,
          adminEmailSent,
          donation: updatedDonation,
          payment: updatedPayment,
        };
      }

      // ------------------------------------------
      // BOOKING REJECTION BRANCH (EMAIL ONLY)
      // ------------------------------------------

      const customer = await strapi.db.query(CUSTOMER_UID).findOne({
        where: { id: payment.customerId },
      });

      if (!customer?.email) {
        throw new Error("Customer email not found.");
      }

      // Reject payment only. Do not cancel linked bookings.
      const updatedPayment = await strapi.documents(PAYMENT_UID).update({
        documentId,
        data: {
          paymentStatus: REJECTED,
          adminRemarks: reason,
        },
      });

      const bookingText = buildBookingText(bookings);
      const bookingHtml = buildBookingRows(bookings);
      const subject = `Payment Verification Update - ${payment.paymentNumber}`;

      const text = `
Hello ${customer.fullName || "Devotee"},

We could not verify your payment proof.

Payment Number: ${payment.paymentNumber}
Amount: ${money(payment.amount)}
Transaction ID: ${payment.transactionId || "Not provided"}

Rejection Reason:
${reason}

Your bookings remain pending. Please update your payment proof.

${bookingText}

Sri Ayyappa Kshetram
`;

      const html = `
<div style="font-family:Arial,sans-serif;background:#f6f6f6;padding:24px">
  <div style="max-width:650px;margin:auto;background:#fff;padding:26px;border-radius:10px">
    ${buildEmailHeader("Payment Could Not Be Verified", "#b42318")}

    <p>Hello ${escapeHtml(customer.fullName || "Devotee")},</p>

    <p>We could not verify your payment proof.</p>

    <p><b>Payment Number:</b> ${escapeHtml(payment.paymentNumber)}</p>
    <p><b>Amount:</b> ${money(payment.amount)}</p>
    <p><b>Transaction ID:</b> ${escapeHtml(payment.transactionId || "Not provided")}</p>

    <div style="padding:14px;background:#fff3f1;border-left:4px solid #b42318;margin:16px 0">
      <b>Rejection Reason</b>
      <p style="margin-bottom:0">${escapeHtml(reason)}</p>
    </div>

    ${bookingHtml}

    <p>Your bookings remain pending. Please update your payment proof.</p>

    <p>Sri Ayyappa Kshetram</p>
  </div>
</div>`;

      let emailSent = false;
      let adminEmailSent = false;

      // 1. Send rejection email to customer (no PDF).
      try {
        await sendEmail({
          customerEmail: customer.email,
          subject,
          text,
          html,
        });
        emailSent = true;
      } catch (error: any) {
        strapi.log.error(
          `[PAYMENT REJECT] Customer email failed: ${error?.message || error}`,
        );
      }

      // 2. Send separate rejection email to admin (no PDF).
      const adminEmail = getAdminEmail();

      if (!adminEmail) {
        strapi.log.error("[PAYMENT REJECT] ADMIN_EMAIL is missing in .env");
      } else {
        const adminSubject = `PAYMENT REJECTED - ${payment.paymentNumber} | Sri Ayyappa Kshetram`;

        const adminText = `
PAYMENT REJECTED
SRI AYYAPPA KSHETRAM

A customer payment has been marked as rejected.

Customer Name: ${customer.fullName || "Devotee"}
Customer Phone: ${customer.phoneNumber || "Not provided"}
Customer Email: ${customer.email}

Payment Number: ${payment.paymentNumber}
Amount: ${money(payment.amount)}
Transaction ID: ${payment.transactionId || "Not provided"}
Payment Status: REJECTED

Rejection Reason:
${reason}

${bookingText}

Sri Ayyappa Kshetram
`;

        const adminHtml = `
<div style="font-family:Arial,sans-serif;background:#f4f4f4;padding:24px">
  <div style="max-width:700px;margin:auto;background:#fff;padding:28px;border-radius:10px">
    ${buildEmailHeader("Payment Rejected", "#b42318")}

    <p>A customer payment has been marked as rejected.</p>

    <h3 style="color:#791728">Customer Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Customer Name</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(customer.fullName || "Devotee")}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Phone</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(customer.phoneNumber || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Email</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(customer.email)}</td>
      </tr>
    </table>

    <h3 style="color:#791728">Payment Details</h3>
    <table style="width:100%;border-collapse:collapse">
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Payment Number</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${escapeHtml(payment.paymentNumber)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Amount</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b>${money(payment.amount)}</b></td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Transaction ID / UTR</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${escapeHtml(payment.transactionId || "Not provided")}</td>
      </tr>
      <tr>
        <td style="padding:10px;border-bottom:1px solid #eee">Status</td>
        <td style="padding:10px;border-bottom:1px solid #eee"><b style="color:#b42318">REJECTED</b></td>
      </tr>
    </table>

    <div style="padding:14px;background:#fff3f1;border-left:4px solid #b42318;margin:16px 0">
      <b>Rejection Reason</b>
      <p style="margin-bottom:0">${escapeHtml(reason)}</p>
    </div>

    <h3 style="color:#791728">Booking Details</h3>
    ${bookingHtml}

    <p>Sri Ayyappa Kshetram</p>
  </div>
</div>`;

        try {
          await sendRawEmail({
            to: adminEmail,
            subject: adminSubject,
            text: adminText,
            html: adminHtml,
            logPrefix: "[PAYMENT REJECT ADMIN]",
          });
          adminEmailSent = true;
        } catch (error: any) {
          strapi.log.error(
            `[PAYMENT REJECT] Admin email failed: ${error?.message || error}`,
          );
        }
      }

      return {
        message: emailSent
          ? "Payment rejected and notification emails sent."
          : "Payment rejected, but customer notification email could not be sent. Check Strapi logs.",
        emailSent,
        adminEmailSent,
        payment: updatedPayment,
      };
    },
  };
});