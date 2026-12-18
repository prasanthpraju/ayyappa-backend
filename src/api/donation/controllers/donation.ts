import { factories } from "@strapi/strapi";

const DONATION_UID = "api::donation.donation" as const;
const CUSTOMER_UID = "api::customer.customer" as const;
const ACCESS_COOKIE = "sak_customer_access";

interface AuthenticatedCustomer {
  id: number;
  email: string;
}

export default factories.createCoreController(
  DONATION_UID as any,
  ({ strapi }) => {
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
        email: String(customer.email).trim().toLowerCase(),
      };
    };

    return {
      // ------------------------------------------
      // CUSTOMER: DONATION HISTORY
      // GET /api/donations/my-donations
      // ------------------------------------------

      async myDonations(ctx) {
        try {
          const customer = await getAuthenticatedCustomer(ctx);

          if (!customer) {
            return ctx.unauthorized(
              "Please login to view your donation history.",
            );
          }

          const donationService = strapi.service(DONATION_UID) as any;
          const donations =
            await donationService.getCustomerDonations(customer);

          return ctx.send({
            success: true,
            donations,
          });
        } catch (error: any) {
          strapi.log.error("Customer donation history error:", error);

          return ctx.badRequest(
            error?.message || "Unable to load donation history.",
          );
        }
      },
    };
  },
);