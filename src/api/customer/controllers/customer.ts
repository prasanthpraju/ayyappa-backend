
import { factories } from "@strapi/strapi";

const CUSTOMER_UID = "api::customer.customer";

const ACCESS_COOKIE = "sak_customer_access";
const REFRESH_COOKIE = "sak_customer_refresh";

const ACCESS_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const REFRESH_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

const isProduction = process.env.NODE_ENV === "production";

const cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: "lax" as const,
  overwrite: true,
  path: "/",
};

const setAuthCookies = (ctx: any, tokens: any) => {
  ctx.cookies.set(ACCESS_COOKIE, tokens.accessToken, {
    ...cookieOptions,
    maxAge: ACCESS_MAX_AGE,
  });

  ctx.cookies.set(REFRESH_COOKIE, tokens.refreshToken, {
    ...cookieOptions,
    maxAge: REFRESH_MAX_AGE,
  });
};

const clearAuthCookies = (ctx: any) => {
  ctx.cookies.set(ACCESS_COOKIE, "", {
    ...cookieOptions,
    maxAge: 0,
    expires: new Date(0),
  });

  ctx.cookies.set(REFRESH_COOKIE, "", {
    ...cookieOptions,
    maxAge: 0,
    expires: new Date(0),
  });
};

const getCustomerService = () => strapi.service(CUSTOMER_UID) as any;

const getAuthenticatedCustomer = async (ctx: any) => {
  const accessToken = ctx.cookies.get(ACCESS_COOKIE);

  if (!accessToken) {
    throw new Error("Authentication required. Please log in.");
  }

  return getCustomerService().authenticate(accessToken);
};

export default factories.createCoreController(
  CUSTOMER_UID,
  ({ strapi }) => ({
    // ------------------------------------------
    // REGISTER
    // ------------------------------------------

    async register(ctx) {
      try {
        const customer = await getCustomerService().register(
          ctx.request.body
        );

        ctx.status = 201;

        ctx.body = {
          success: true,
          message: "Registration successful. Please log in.",
          customer,
        };
      } catch (error: any) {
        ctx.status = 400;

        ctx.body = {
          success: false,
          message: error.message || "Registration failed",
        };
      }
    },

    // ------------------------------------------
    // LOGIN
    // ------------------------------------------

    async login(ctx) {
      try {
        const { email, password } = ctx.request.body || {};

        const tokens = await getCustomerService().login(
          email,
          password
        );

        setAuthCookies(ctx, tokens);

        // Tokens are sent only as HttpOnly cookies.
        // Never return tokens in the response body.
        ctx.body = {
          success: true,
          message: "Login successful",
          customer: tokens.customer,
        };
      } catch (error: any) {
        ctx.status = 401;

        ctx.body = {
          success: false,
          message: error.message || "Login failed",
        };
      }
    },

    // ------------------------------------------
    // CURRENT CUSTOMER
    // ------------------------------------------

    async me(ctx) {
      try {
        const customer = await getAuthenticatedCustomer(ctx);

        ctx.body = {
          success: true,
          customer,
        };
      } catch (error: any) {
        ctx.status = 401;

        ctx.body = {
          success: false,
          message: error.message || "Unauthorized",
        };
      }
    },

    // ------------------------------------------
    // CHANGE PASSWORD
    // ------------------------------------------

    async changePassword(ctx) {
      try {
        // Get authenticated customer from HttpOnly access cookie
        const customer = await getAuthenticatedCustomer(ctx);

        const {
          currentPassword,
          newPassword,
          confirmPassword,
        } = ctx.request.body || {};

        // Validate required fields
        if (
          !currentPassword ||
          !newPassword ||
          !confirmPassword
        ) {
          ctx.status = 400;

          ctx.body = {
            success: false,
            message: "All password fields are required",
          };

          return;
        }

        // Change password using authenticated customer's ID
        const result = await getCustomerService().changePassword(
          customer.id,
          currentPassword,
          newPassword,
          confirmPassword
        );

        // IMPORTANT:
        // Do not clear authentication cookies here.
        // Keep the customer logged in after password change.

        ctx.status = 200;

        ctx.body = {
          success: true,
          ...result,
        };
      } catch (error: any) {
        const message =
          error?.message || "Unable to change password";

        const isAuthError =
          message.includes("Authentication") ||
          message.includes("Session expired") ||
          message.includes("Invalid authentication");

        ctx.status = isAuthError ? 401 : 400;

        ctx.body = {
          success: false,
          message,
        };
      }
    },

    // ------------------------------------------
    // UPDATE PROFILE
    // ------------------------------------------

    async updateProfile(ctx) {
      try {
        const customer = await getAuthenticatedCustomer(ctx);

        const updatedCustomer =
          await getCustomerService().updateProfile(
            customer.id,
            ctx.request.body || {}
          );

        ctx.body = {
          success: true,
          message: "Profile updated successfully",
          customer: updatedCustomer,
        };
      } catch (error: any) {
        ctx.status = error.message?.includes("Authentication")
          ? 401
          : 400;

        ctx.body = {
          success: false,
          message:
            error.message || "Unable to update profile",
        };
      }
    },

    // ------------------------------------------
    // REFRESH ACCESS TOKEN
    // ------------------------------------------

    async refresh(ctx) {
      try {
        const refreshToken = ctx.cookies.get(REFRESH_COOKIE);

        if (!refreshToken) {
          throw new Error(
            "Refresh session not found. Please log in."
          );
        }

        const tokens =
          await getCustomerService().refresh(refreshToken);

        // Refresh-token rotation:
        // Old refresh token is replaced by a new one.
        setAuthCookies(ctx, tokens);

        ctx.body = {
          success: true,
          message: "Session refreshed successfully",
          customer: tokens.customer,
        };
      } catch (error: any) {
        clearAuthCookies(ctx);

        ctx.status = 401;

        ctx.body = {
          success: false,
          message:
            error.message || "Session expired. Please log in.",
        };
      }
    },

    // ------------------------------------------
    // LOGOUT
    // ------------------------------------------

    async logout(ctx) {
      try {
        const refreshToken = ctx.cookies.get(REFRESH_COOKIE);
        let customerId: number | undefined;

        // Try to identify current customer using access cookie.
        const accessToken = ctx.cookies.get(ACCESS_COOKIE);

        if (accessToken) {
          try {
            const customer =
              await getCustomerService().authenticate(accessToken);

            customerId = customer.id;
          } catch {
            // Access token may have expired.
            // Refresh token can still identify the session.
          }
        }

        await getCustomerService().logout(
          refreshToken,
          customerId
        );

        clearAuthCookies(ctx);

        ctx.body = {
          success: true,
          message: "Logged out successfully",
        };
      } catch (error: any) {
        // Always clear browser cookies even if revocation fails.
        clearAuthCookies(ctx);

        ctx.status = 400;

        ctx.body = {
          success: false,
          message: error.message || "Logout failed",
        };
      }
    },

    // ------------------------------------------
    // FORGOT PASSWORD
    // ------------------------------------------

    async forgotPassword(ctx) {
      try {
        const { email } = ctx.request.body || {};

        const result =
          await getCustomerService().forgotPassword(email);

        ctx.body = {
          success: true,
          ...result,
        };
      } catch (error: any) {
        ctx.status = 400;

        ctx.body = {
          success: false,
          message:
            error.message || "Unable to process request",
        };
      }
    },

    // ------------------------------------------
    // CHECK EMAIL REGISTRATION
    // ------------------------------------------

    async checkEmail(ctx) {
      try {
        const email = String(ctx.query.email || "")
          .trim()
          .toLowerCase();

        if (!email) {
          ctx.status = 400;

          ctx.body = {
            success: false,
            message: "Email is required",
          };

          return;
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(email)) {
          ctx.status = 400;

          ctx.body = {
            success: false,
            message: "Please enter a valid email address",
          };

          return;
        }

        const customer = await strapi.db
          .query(CUSTOMER_UID)
          .findOne({
            where: {
              email: {
                $eqi: email,
              },
            },
            select: ["id"],
          });

        ctx.body = {
          success: true,
          exists: Boolean(customer),
        };
      } catch (error: any) {
        strapi.log.error(
          "Customer email check failed:",
          error
        );

        ctx.status = 500;

        ctx.body = {
          success: false,
          message: "Unable to verify email. Please try again.",
        };
      }
    },

    // ------------------------------------------
    // RESET PASSWORD
    // ------------------------------------------

    async resetPassword(ctx) {
      try {
        const {
          token,
          newPassword,
          confirmPassword,
        } = ctx.request.body || {};

        const result =
          await getCustomerService().resetPassword(
            token,
            newPassword,
            confirmPassword
          );

        // Password reset revokes existing sessions.
        clearAuthCookies(ctx);

        ctx.body = {
          success: true,
          ...result,
        };
      } catch (error: any) {
        ctx.status = 400;

        ctx.body = {
          success: false,
          message:
            error.message || "Password reset failed",
        };
      }
    },
  })
);
