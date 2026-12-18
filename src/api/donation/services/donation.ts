import { factories } from "@strapi/strapi";

const DONATION_UID = "api::donation.donation" as const;

interface AuthenticatedCustomer {
  id: number;
  email: string;
}

export default factories.createCoreService(DONATION_UID, ({ strapi }) => ({
  async getCustomerDonations(customer: AuthenticatedCustomer) {
    if (!customer?.id || !customer?.email) {
      throw new Error("Customer authentication is required.");
    }

    const customerId = Number(customer.id);
    const normalizedEmail = String(customer.email).trim().toLowerCase();

    const donations = await strapi.documents(DONATION_UID).findMany({
      filters: {
        $or: [
          { customerId },
          {
            $and: [
              { customerId: { $null: true } },
              { email: { $eqi: normalizedEmail } },
            ],
          },
        ],
      },
      sort: ["createdAt:desc"],
      fields: [
        "documentId",
        "donationNumber",
        "donorName",
        "phoneNumber",
        "email",
        "donationType",
        "amount",
        "paymentStatus",
        "createdAt",
        "verifiedAt",
        "adminRemarks",
      ],
      populate: {
        payment: {
          fields: [
            "paymentNumber",
            "transactionId",
            "paymentStatus",
            "verifiedAt",
            "adminRemarks",
          ],
          populate: {
            paymentScreenshot: {
              fields: ["url", "name"],
            },
          },
        },
      },
    });

    return (donations || []).map((donation: any) => {
      const linkedPayment = donation.payment || null;
      const screenshotUrl =
        typeof linkedPayment?.paymentScreenshot?.url === "string"
          ? linkedPayment.paymentScreenshot.url
          : null;

      return {
        documentId: donation.documentId,
        donationNumber: donation.donationNumber,
        donorName: donation.donorName,
        phoneNumber: donation.phoneNumber,
        email: donation.email,
        donationType: donation.donationType,
        amount: donation.amount,
        paymentStatus: donation.paymentStatus,
        createdAt: donation.createdAt,
        verifiedAt: donation.verifiedAt || linkedPayment?.verifiedAt || null,
        paymentNumber: linkedPayment?.paymentNumber || null,
        transactionId: linkedPayment?.transactionId || null,
        linkedPaymentStatus: linkedPayment?.paymentStatus || null,
        adminRemarks:
          donation.adminRemarks || linkedPayment?.adminRemarks || null,
        paymentScreenshotUrl: screenshotUrl,
        payment: linkedPayment
          ? {
              paymentNumber: linkedPayment.paymentNumber || null,
              transactionId: linkedPayment.transactionId || null,
              paymentStatus: linkedPayment.paymentStatus || null,
              verifiedAt: linkedPayment.verifiedAt || null,
              adminRemarks: linkedPayment.adminRemarks || null,
              paymentScreenshotUrl: screenshotUrl,
            }
          : null,
      };
    });
  },
}));