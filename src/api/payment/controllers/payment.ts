import { factories } from "@strapi/strapi";

const PAYMENT_UID = "api::payment.payment" as const;
const CUSTOMER_UID = "api::customer.customer" as const;
const BOOKING_UID = "api::booking.booking" as const;

const ACCESS_COOKIE = "sak_customer_access";
const MAX_SCREENSHOT_SIZE = 5 * 1024 * 1024;

interface AuthenticatedCustomer {
  id: number;
  email: string;
}

export default factories.createCoreController(
  PAYMENT_UID as any,
  ({ strapi }) => {
    // ------------------------------------------
    // CUSTOMER AUTHENTICATION
    // ------------------------------------------

    const getAuthenticatedCustomer = async (
      ctx: any,
    ): Promise<AuthenticatedCustomer | null> => {
      const accessToken = ctx.cookies.get(ACCESS_COOKIE);

      if (!accessToken) {
        return null;
      }

      const customerService = strapi.service(CUSTOMER_UID) as any;
      const customer = await customerService.authenticate(accessToken);

      if (!customer?.id || !customer?.email) {
        return null;
      }

      return {
        id: Number(customer.id),
        email: String(customer.email),
      };
    };

    // ------------------------------------------
    // STRAPI ADMIN AUTHENTICATION
    // ------------------------------------------

    const getAuthenticatedAdmin = async (ctx: any) => {
      try {
        const authorization = String(
          ctx.request.header.authorization || "",
        );

        const [scheme, token] = authorization.split(" ");

        if (scheme?.toLowerCase() !== "bearer" || !token) {
          return null;
        }

        const sessionManager = (strapi as any).sessionManager("admin");

        const result = await sessionManager.validateAccessToken(token);

        if (
          !result?.isValid ||
          result.payload?.type !== "access" ||
          !result.payload?.userId
        ) {
          return null;
        }

        const adminId = Number(result.payload.userId);

        if (!Number.isInteger(adminId) || adminId <= 0) {
          return null;
        }

        const adminUser = await strapi.db.query("admin::user").findOne({
          where: {
            id: adminId,
          },
        });

        if (!adminUser || adminUser.isActive === false) {
          return null;
        }

        return adminUser;
      } catch (error: any) {
        strapi.log.warn(
          `[PAYMENT ADMIN AUTH] ${
            error?.message || "Invalid admin session"
          }`,
        );

        return null;
      }
    };

    // ------------------------------------------
    // SCREENSHOT UPLOAD
    // ------------------------------------------

    const uploadPaymentScreenshot = async (
      file: any,
    ): Promise<number> => {
      if (!file) {
        throw new Error("Payment screenshot is required.");
      }

      const mimeType = String(file.type || file.mimetype || "");

      if (!mimeType.startsWith("image/")) {
        throw new Error("Payment proof must be an image.");
      }

      if (Number(file.size) > MAX_SCREENSHOT_SIZE) {
        throw new Error("Payment screenshot must be 5 MB or smaller.");
      }

      const uploadedFiles = await strapi
        .plugin("upload")
        .service("upload")
        .upload({
          data: {
            fileInfo: {
              name: `payment-proof-${Date.now()}`,
              caption: "Customer payment proof",
            },
          },
          files: file,
        });

      if (!uploadedFiles?.length || !uploadedFiles[0]?.id) {
        throw new Error("Payment screenshot upload failed.");
      }

      return Number(uploadedFiles[0].id);
    };

    return {
      // ------------------------------------------
      // CUSTOMER: SUBMIT PAYMENT
      // POST /api/payments/submit
      // ------------------------------------------

      async submit(ctx) {
        let screenshotId: number | undefined;

        try {
          const customer = await getAuthenticatedCustomer(ctx);

          if (!customer) {
            return ctx.unauthorized("Please login to submit payment.");
          }

          const body = ctx.request.body as any;

          let bookingDocumentIds = body?.bookingDocumentIds;

          if (typeof bookingDocumentIds === "string") {
            try {
              bookingDocumentIds = JSON.parse(bookingDocumentIds);
            } catch {
              return ctx.badRequest("Invalid booking document IDs.");
            }
          }

          if (
            !Array.isArray(bookingDocumentIds) ||
            bookingDocumentIds.length === 0 ||
            !bookingDocumentIds.every(
              (id: unknown) =>
                typeof id === "string" && id.trim().length > 0,
            )
          ) {
            return ctx.badRequest("Please provide valid booking IDs.");
          }

          bookingDocumentIds = [
            ...new Set(
              bookingDocumentIds.map((id: string) => id.trim()),
            ),
          ];

          const transactionId =
            typeof body?.transactionId === "string"
              ? body.transactionId.trim()
              : "";

          const requestFiles = ctx.request.files as any;

          let screenshotFile =
            requestFiles?.paymentScreenshot ||
            requestFiles?.screenshot ||
            null;

          if (Array.isArray(screenshotFile)) {
            screenshotFile = screenshotFile[0];
          }

          if (!transactionId && !screenshotFile) {
            return ctx.badRequest(
              "Please provide a transaction ID or payment screenshot.",
            );
          }

          const bookings = await strapi.documents(BOOKING_UID).findMany({
            filters: {
              documentId: { $in: bookingDocumentIds },
              customerId: customer.id,
            },
            fields: ["documentId", "bookingStatus"],
          });

          if (bookings.length !== bookingDocumentIds.length) {
            return ctx.badRequest(
              "One or more bookings are invalid or do not belong to your account.",
            );
          }

          if (
            bookings.some(
              (booking: any) => booking.bookingStatus !== "PENDING",
            )
          ) {
            return ctx.badRequest(
              "One or more bookings are not eligible for payment.",
            );
          }

          if (screenshotFile) {
            screenshotId =
              await uploadPaymentScreenshot(screenshotFile);
          }

          const paymentService = strapi.service(PAYMENT_UID) as any;

          const result = await paymentService.submitPayment(
            {
              bookingDocumentIds,
              transactionId,
              screenshotId,
            },
            customer,
          );

          return ctx.send({
            success: true,
            ...result,
          });
        } catch (error: any) {
          strapi.log.error("Payment submission error:", error);

          return ctx.badRequest(
            error?.message || "Unable to submit payment.",
          );
        }
      },

      // ------------------------------------------
      // GUEST: SUBMIT DONATION PAYMENT PROOF
      // POST /api/payments/donations/submit
      // No customer login/registration required.
      // ------------------------------------------

      async submitDonation(ctx) {
        try {
          const body = ctx.request.body as any;
          const donorName = String(body?.donorName || "").trim();
          const phoneNumber = String(body?.phoneNumber || "").trim();
          const email = String(body?.email || "").trim();
          const donationType = String(body?.donationType || "").trim();
          const amount = Number(body?.amount);
          const transactionId =
            typeof body?.transactionId === "string"
              ? body.transactionId.trim()
              : "";

          const allowedTypes = [
            "ANNADHANAM",
            "NITHYA_POOJA",
            "TEMPLE_MAINTENANCE",
            "THIRU_UTHSAVAM",
          ];

          if (!donorName || !phoneNumber || !email) {
            return ctx.badRequest(
              "Donor name, phone number and email are required.",
            );
          }

          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return ctx.badRequest("Please provide a valid email address.");
          }

          if (!allowedTypes.includes(donationType)) {
            return ctx.badRequest(
              "Please select a valid donation purpose.",
            );
          }

          if (!Number.isFinite(amount) || amount < 1) {
            return ctx.badRequest("Donation amount must be at least ₹1.");
          }

          const requestFiles = ctx.request.files as any;

          let screenshotFile =
            requestFiles?.paymentScreenshot ||
            requestFiles?.screenshot ||
            null;

          if (Array.isArray(screenshotFile)) {
            screenshotFile = screenshotFile[0];
          }

          if (!transactionId && !screenshotFile) {
            return ctx.badRequest(
              "Please provide a UPI transaction ID or payment screenshot.",
            );
          }

          let screenshotId: number | undefined;

          if (screenshotFile) {
            screenshotId =
              await uploadPaymentScreenshot(screenshotFile);
          }

          const paymentService = strapi.service(PAYMENT_UID) as any;

          const result = await paymentService.submitDonation({
            donorName,
            phoneNumber,
            email,
            donationType,
            amount,
            transactionId,
            screenshotId,
          });

          return ctx.send({
            success: true,
            ...result,
          });
        } catch (error: any) {
          strapi.log.error("Donation submission error:", error);

          return ctx.badRequest(
            error?.message || "Unable to submit donation.",
          );
        }
      },

      // ------------------------------------------
      // CUSTOMER: PAYMENT HISTORY
      // GET /api/payments/my-payments
      // ------------------------------------------

      async myPayments(ctx) {
        try {
          const customer = await getAuthenticatedCustomer(ctx);

          if (!customer) {
            return ctx.unauthorized(
              "Please login to view your payments.",
            );
          }

          const paymentService = strapi.service(PAYMENT_UID) as any;
          const payments =
            await paymentService.getCustomerPayments(customer);

          return ctx.send({
            success: true,
            payments,
          });
        } catch (error: any) {
          strapi.log.error("Customer payment history error:", error);

          return ctx.badRequest(
            error?.message || "Unable to load payment history.",
          );
        }
      },

      // ------------------------------------------
      // CUSTOMER: UPDATE PAYMENT PROOF
      // PUT /api/payments/:documentId/proof
      // ------------------------------------------

      async updateProof(ctx) {
        try {
          const customer = await getAuthenticatedCustomer(ctx);

          if (!customer) {
            return ctx.unauthorized(
              "Please login to update payment proof.",
            );
          }

          const documentId = String(ctx.params.documentId || "");

          if (!documentId) {
            return ctx.badRequest("Payment document ID is required.");
          }

          const body = ctx.request.body as any;

          const transactionId =
            typeof body?.transactionId === "string"
              ? body.transactionId.trim()
              : undefined;

          const requestFiles = ctx.request.files as any;

          let screenshotFile =
            requestFiles?.paymentScreenshot ||
            requestFiles?.screenshot ||
            null;

          if (Array.isArray(screenshotFile)) {
            screenshotFile = screenshotFile[0];
          }

          if (transactionId === undefined && !screenshotFile) {
            return ctx.badRequest(
              "Please provide a new transaction ID or payment screenshot.",
            );
          }

          const existingPayment = await strapi
            .documents(PAYMENT_UID)
            .findOne({
              documentId,
              fields: ["documentId", "customerId", "paymentStatus"],
            });

          if (
            !existingPayment ||
            Number(existingPayment.customerId) !== Number(customer.id)
          ) {
            return ctx.notFound("Payment not found.");
          }

          if (existingPayment.paymentStatus === "VERIFIED") {
            return ctx.badRequest(
              "Verified payments cannot be modified.",
            );
          }

          let screenshotId: number | undefined;

          if (screenshotFile) {
            screenshotId =
              await uploadPaymentScreenshot(screenshotFile);
          }

          const paymentService = strapi.service(PAYMENT_UID) as any;

          const result = await paymentService.updatePaymentProof(
            documentId,
            {
              transactionId,
              screenshotId,
            },
            customer,
          );

          return ctx.send({
            success: true,
            ...result,
          });
        } catch (error: any) {
          strapi.log.error("Payment proof update error:", error);

          return ctx.badRequest(
            error?.message || "Unable to update payment proof.",
          );
        }
      },

      // ------------------------------------------
      // ADMIN: LIST PAYMENTS
      // GET /api/payments
      // ------------------------------------------

      async adminPayments(ctx) {
        try {
          const adminUser = await getAuthenticatedAdmin(ctx);

          if (!adminUser) {
            return ctx.unauthorized(
              "Administrator authentication required.",
            );
          }

          const paymentService = strapi.service(PAYMENT_UID) as any;
          const payments = await paymentService.getAllPayments();

          return ctx.send({
            success: true,
            payments,
          });
        } catch (error: any) {
          strapi.log.error("Admin payment list error:", error);

          return ctx.internalServerError(
            "Unable to load payments.",
          );
        }
      },

      // ------------------------------------------
      // ADMIN: APPROVE PAYMENT
      // POST /api/payments/:documentId/approve
      // ------------------------------------------

      async approve(ctx) {
        try {
          const adminUser = await getAuthenticatedAdmin(ctx);

          if (!adminUser) {
            return ctx.unauthorized(
              "Administrator authentication required.",
            );
          }

          const documentId = String(ctx.params.documentId || "");

          const adminRemarks = String(
            (ctx.request.body as any)?.adminRemarks || "",
          ).trim();

          if (!documentId) {
            return ctx.badRequest(
              "Payment document ID is required.",
            );
          }

          const paymentService = strapi.service(PAYMENT_UID) as any;

          const result = await paymentService.approvePayment(
            documentId,
            adminRemarks,
          );

          return ctx.send({
            success: true,
            ...result,
          });
        } catch (error: any) {
          strapi.log.error("Payment approval error:", error);

          return ctx.badRequest(
            error?.message || "Unable to approve payment.",
          );
        }
      },

      // ------------------------------------------
      // ADMIN: REJECT PAYMENT
      // POST /api/payments/:documentId/reject
      // ------------------------------------------

      async reject(ctx) {
        try {
          const adminUser = await getAuthenticatedAdmin(ctx);

          if (!adminUser) {
            return ctx.unauthorized(
              "Administrator authentication required.",
            );
          }

          const documentId = String(ctx.params.documentId || "");

          const adminRemarks = String(
            (ctx.request.body as any)?.adminRemarks || "",
          ).trim();

          if (!documentId) {
            return ctx.badRequest(
              "Payment document ID is required.",
            );
          }

          if (!adminRemarks) {
            return ctx.badRequest(
              "Please provide a rejection reason.",
            );
          }

          const paymentService = strapi.service(PAYMENT_UID) as any;

          const result = await paymentService.rejectPayment(
            documentId,
            adminRemarks,
          );

          return ctx.send({
            success: true,
            ...result,
          });
        } catch (error: any) {
          strapi.log.error("Payment rejection error:", error);

          return ctx.badRequest(
            error?.message || "Unable to reject payment.",
          );
        }
      },
    };
  },
);