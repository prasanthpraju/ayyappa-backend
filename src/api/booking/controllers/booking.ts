import { factories } from "@strapi/strapi";

const BOOKING_UID = "api::booking.booking" as const;
const CUSTOMER_UID = "api::customer.customer" as const;

const ACCESS_COOKIE = "sak_customer_access";

export default factories.createCoreController(
  BOOKING_UID,
  ({ strapi }) => ({
    // ==========================================
    // SUBMIT BOOKING
    // ==========================================
    async submit(ctx) {
      try {
        // 1. Require customer login
        const accessToken = ctx.cookies.get(ACCESS_COOKIE);

        if (!accessToken) {
          return ctx.unauthorized(
            "Please log in before booking a pooja."
          );
        }

        // 2. Authenticate customer
        const customerService = strapi.service(CUSTOMER_UID) as any;
        const customer = await customerService.authenticate(accessToken);

        if (!customer?.id) {
          return ctx.unauthorized(
            "Your session is invalid. Please log in again."
          );
        }

        // 3. Read request data
        const input =
          ctx.request.body?.data ?? ctx.request.body;

        if (!input || typeof input !== "object") {
          return ctx.badRequest("Invalid booking data.");
        }

        // 4. Create booking with authenticated customer
        const bookingService = strapi.service(BOOKING_UID) as any;

        const result = await bookingService.submitBooking(
          input,
          customer
        );

        ctx.status = 201;
        ctx.body = {
          success: true,
          message:
            "Booking created successfully. Complete payment to confirm it.",
          data: result,
        };
      } catch (error: any) {
        strapi.log.error(
          "Booking submission failed:",
          error
        );

        ctx.status = 400;
        ctx.body = {
          success: false,
          message:
            error.message || "Unable to create booking.",
        };
      }
    },

    // ==========================================
    // CANCEL BOOKING
    // ==========================================
    async cancel(ctx) {
      try {
        // 1. Require customer login
        const accessToken = ctx.cookies.get(ACCESS_COOKIE);

        if (!accessToken) {
          return ctx.unauthorized(
            "Please log in to cancel your booking."
          );
        }

        // 2. Authenticate customer
        const customerService = strapi.service(CUSTOMER_UID) as any;
        const customer = await customerService.authenticate(accessToken);

        if (!customer?.id) {
          return ctx.unauthorized(
            "Your session is invalid. Please log in again."
          );
        }

        // 3. Get booking document ID
        const { documentId } = ctx.params;

        if (!documentId) {
          return ctx.badRequest("Booking ID is required.");
        }

        // 4. Find booking
        const booking = await strapi.documents(BOOKING_UID).findOne({
          documentId,
        });

        if (!booking) {
          return ctx.notFound("Booking not found.");
        }

        // 5. Verify booking ownership
        if (Number(booking.customerId) !== Number(customer.id)) {
          return ctx.forbidden(
            "You are not authorized to cancel this booking."
          );
        }

        // 6. Cancel booking
        const bookingService = strapi.service(BOOKING_UID) as any;
        const result = await bookingService.cancelBooking(documentId);

        ctx.body = result;
      } catch (error: any) {
        strapi.log.error(
          "Booking cancellation failed:",
          error
        );

        ctx.status = 400;
        ctx.body = {
          success: false,
          message:
            error.message || "Unable to cancel booking.",
        };
      }
    },
  })
);