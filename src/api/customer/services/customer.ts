
import { factories } from "@strapi/strapi";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";

const CUSTOMER_UID = "api::customer.customer";
const DONATION_UID = "api::donation.donation";
const PAYMENT_UID = "api::payment.payment";

const ACCESS_TOKEN_EXPIRES_IN = "7d";
const REFRESH_TOKEN_EXPIRES_IN = "30d";

const getJwtSecret = () => {
  const secret =
    process.env.CUSTOMER_JWT_SECRET || process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("CUSTOMER_JWT_SECRET is not configured");
  }

  return secret;
};

const hashToken = (token: string) =>
  crypto.createHash("sha256").update(token).digest("hex");

const sanitizeCustomer = (customer: any) => {
  if (!customer) return null;

  return {
    id: customer.id,
    documentId: customer.documentId,
    fullName: customer.fullName,
    email: customer.email,
    phoneNumber: customer.phoneNumber,
    address: customer.address,
    isActive: customer.isActive,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
  };
};

const createAccessToken = (customerId: number) => {
  return jwt.sign(
    {
      customerId,
      type: "customer",
      tokenType: "access",
    },
    getJwtSecret(),
    { expiresIn: ACCESS_TOKEN_EXPIRES_IN }
  );
};

const createRefreshToken = (customerId: number) => {
  return jwt.sign(
    {
      customerId,
      type: "customer",
      tokenType: "refresh",
      jti: crypto.randomUUID(),
    },
    getJwtSecret(),
    { expiresIn: REFRESH_TOKEN_EXPIRES_IN }
  );
};

const createTokenPair = async (customer: any) => {
  const accessToken = createAccessToken(customer.id);
  const refreshToken = createRefreshToken(customer.id);

  await strapi.db.query(CUSTOMER_UID).update({
    where: { id: customer.id },
    data: {
      refreshTokenHash: hashToken(refreshToken),
    },
  });

  return {
    accessToken,
    refreshToken,
    customer: sanitizeCustomer(customer),
  };
};

export default factories.createCoreService(
  CUSTOMER_UID,
  ({ strapi }) => ({
    // ------------------------------------------
    // REGISTER
    // ------------------------------------------

    async register(data: any) {
      const {
        fullName,
        email,
        phoneNumber,
        password,
        confirmPassword,
      } = data;

      if (
        !fullName ||
        !email ||
        !phoneNumber ||
        !password ||
        !confirmPassword
      ) {
        throw new Error("All required fields must be provided");
      }

      const normalizedEmail = String(email).trim().toLowerCase();
      const normalizedPhone = String(phoneNumber).trim();

      if (password !== confirmPassword) {
        throw new Error("Passwords do not match");
      }

      if (String(password).length < 8) {
        throw new Error("Password must contain at least 8 characters");
      }

      const existingEmail = await strapi.db
        .query(CUSTOMER_UID)
        .findOne({
          where: { email: normalizedEmail },
        });

      if (existingEmail) {
        throw new Error("Email is already registered");
      }

      const existingPhone = await strapi.db
        .query(CUSTOMER_UID)
        .findOne({
          where: { phoneNumber: normalizedPhone },
        });

      if (existingPhone) {
        throw new Error("Phone number is already registered");
      }

      const hashedPassword = await bcrypt.hash(password, 12);

      const customer = await strapi.db
        .query(CUSTOMER_UID)
        .create({
          data: {
            fullName: String(fullName).trim(),
            email: normalizedEmail,
            phoneNumber: normalizedPhone,
            password: hashedPassword,
            isActive: true,
          },
        });

      return sanitizeCustomer(customer);
    },

    // ------------------------------------------
    // LOGIN
    // ------------------------------------------

    async login(email: string, password: string) {
      if (!email || !password) {
        throw new Error("Email and password are required");
      }

      const normalizedEmail = String(email).trim().toLowerCase();

      const customer = await strapi.db
        .query(CUSTOMER_UID)
        .findOne({
          where: { email: normalizedEmail },
        });

      if (!customer || !customer.password) {
        throw new Error("Invalid email or password");
      }

      const passwordMatches = await bcrypt.compare(
        password,
        customer.password
      );

      if (!passwordMatches) {
        throw new Error("Invalid email or password");
      }

      if (!customer.isActive) {
        throw new Error("Your account is inactive. Please contact support.");
      }

      return createTokenPair(customer);
    },

    // ------------------------------------------
    // ACCESS TOKEN AUTHENTICATION
    // ------------------------------------------

    async authenticate(accessToken: string) {
      if (!accessToken) {
        throw new Error("Authentication required");
      }

      let decoded: any;

      try {
        decoded = jwt.verify(accessToken, getJwtSecret());
      } catch {
        throw new Error("Session expired. Please log in again.");
      }

      if (
        decoded.type !== "customer" ||
        decoded.tokenType !== "access" ||
        !decoded.customerId
      ) {
        throw new Error("Invalid authentication token");
      }

      const customer = await strapi.db
        .query(CUSTOMER_UID)
        .findOne({
          where: { id: decoded.customerId },
        });

      if (!customer || !customer.isActive) {
        throw new Error("Customer account not found or inactive");
      }

      return sanitizeCustomer(customer);
    },

    // ------------------------------------------
    // REFRESH TOKEN ROTATION
    // ------------------------------------------

    async refresh(refreshToken: string) {
      if (!refreshToken) {
        throw new Error("Refresh token is required");
      }

      let decoded: any;

      try {
        decoded = jwt.verify(refreshToken, getJwtSecret());
      } catch {
        throw new Error("Refresh session expired. Please log in again.");
      }

      if (
        decoded.type !== "customer" ||
        decoded.tokenType !== "refresh" ||
        !decoded.customerId
      ) {
        throw new Error("Invalid refresh token");
      }

      const customer = await strapi.db
        .query(CUSTOMER_UID)
        .findOne({
          where: { id: decoded.customerId },
        });

      if (!customer || !customer.isActive || !customer.refreshTokenHash) {
        throw new Error("Session is no longer valid. Please log in again.");
      }

      const incomingHash = hashToken(refreshToken);
      const storedHash = customer.refreshTokenHash;

      const incomingBuffer = Buffer.from(incomingHash, "hex");
      const storedBuffer = Buffer.from(storedHash, "hex");

      if (
        incomingBuffer.length !== storedBuffer.length ||
        !crypto.timingSafeEqual(incomingBuffer, storedBuffer)
      ) {
        throw new Error("Refresh token has already been used or revoked");
      }

      // Issue a new token pair and replace the stored refresh-token hash.
      return createTokenPair(customer);
    },

    // ------------------------------------------
    // LOGOUT / REVOKE REFRESH TOKEN
    // ------------------------------------------

    async logout(refreshToken?: string, customerId?: number) {
      let targetCustomerId = customerId;

      if (refreshToken) {
        try {
          const decoded: any = jwt.verify(
            refreshToken,
            getJwtSecret()
          );

          if (
            decoded.type === "customer" &&
            decoded.tokenType === "refresh"
          ) {
            targetCustomerId = decoded.customerId;
          }
        } catch {
          // An expired refresh token cannot be used to identify a session.
        }
      }

      if (targetCustomerId) {
        await strapi.db.query(CUSTOMER_UID).update({
          where: { id: targetCustomerId },
          data: {
            refreshTokenHash: null,
          },
        });
      }

      return { success: true };
    },

    // ------------------------------------------
    // UPDATE PROFILE
    // ------------------------------------------

    async updateProfile(customerId: number, data: any) {
      const customer = await strapi.db
        .query(CUSTOMER_UID)
        .findOne({
          where: { id: customerId },
        });

      if (!customer || !customer.isActive) {
        throw new Error("Customer not found");
      }

      const updateData: any = {};
      const previousEmail = String(customer.email || "").trim().toLowerCase();
      let newEmail: string | null = null;

      if (data.fullName !== undefined) {
        if (!String(data.fullName).trim()) {
          throw new Error("Full name cannot be empty");
        }

        updateData.fullName = String(data.fullName).trim();
      }

      if (data.email !== undefined) {
        const normalizedEmail = String(data.email).trim().toLowerCase();

        if (!normalizedEmail) {
          throw new Error("Email address cannot be empty");
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
          throw new Error("Please enter a valid email address");
        }

        if (normalizedEmail !== previousEmail) {
          const existingEmail = await strapi.db
            .query(CUSTOMER_UID)
            .findOne({
              where: {
                email: { $eqi: normalizedEmail },
                id: { $ne: customerId },
              },
            });

          if (existingEmail) {
            throw new Error("Email is already registered");
          }

          updateData.email = normalizedEmail;
          newEmail = normalizedEmail;
        }
      }

      if (data.phoneNumber !== undefined) {
        const phoneNumber = String(data.phoneNumber).trim();

        if (!phoneNumber) {
          throw new Error("Phone number cannot be empty");
        }

        const existingPhone = await strapi.db
          .query(CUSTOMER_UID)
          .findOne({
            where: {
              phoneNumber,
              id: { $ne: customerId },
            },
          });

        if (existingPhone) {
          throw new Error("Phone number is already registered");
        }

        updateData.phoneNumber = phoneNumber;
      }

      if (data.address !== undefined) {
        updateData.address = data.address;
      }

      let updatedCustomer: any;

      await strapi.db.transaction(async () => {
        if (newEmail && previousEmail) {
          // Link any prior guest donations matching the old email to customerId
          // so donation history remains accessible after the email change.
          await strapi.db.query(DONATION_UID).updateMany({
            where: {
              customerId: { $null: true },
              email: { $eqi: previousEmail },
            },
            data: {
              customerId,
            },
          });

          // Ensure pending donations send verification/rejection emails to the new address.
          await strapi.db.query(DONATION_UID).updateMany({
            where: {
              customerId,
              paymentStatus: "PENDING_VERIFICATION",
            },
            data: {
              email: newEmail,
            },
          });

          // Keep pending payment customerEmail in sync.
          await strapi.db.query(PAYMENT_UID).updateMany({
            where: {
              customerId,
              paymentStatus: "PENDING_VERIFICATION",
            },
            data: {
              customerEmail: newEmail,
            },
          });
        }

        updatedCustomer = await strapi.db
          .query(CUSTOMER_UID)
          .update({
            where: { id: customerId },
            data: updateData,
          });
      });

      return sanitizeCustomer(updatedCustomer);
    },

    // ------------------------------------------
    // CHANGE PASSWORD (AUTHENTICATED CUSTOMER)
    // ------------------------------------------

    async changePassword(
      customerId: number,
      currentPassword: string,
      newPassword: string,
      confirmPassword: string
    ) {
      if (!customerId || !currentPassword || !newPassword || !confirmPassword) {
        throw new Error("All password fields are required");
      }

      if (newPassword !== confirmPassword) {
        throw new Error("New password and confirmation do not match");
      }

      if (newPassword.length < 8) {
        throw new Error("New password must contain at least 8 characters");
      }

      if (currentPassword === newPassword) {
        throw new Error("New password must be different from your current password");
      }

      const customer = await strapi.db.query(CUSTOMER_UID).findOne({
        where: { id: customerId },
      });

      if (!customer || !customer.isActive || !customer.password) {
        throw new Error("Customer account not found or inactive");
      }

      const currentPasswordMatches = await bcrypt.compare(
        currentPassword,
        customer.password
      );

      if (!currentPasswordMatches) {
        throw new Error("Your current password is incorrect");
      }

      const hashedPassword = await bcrypt.hash(newPassword, 12);

      await strapi.db.query(CUSTOMER_UID).update({
        where: { id: customerId },
        data: {
          password: hashedPassword,
          refreshTokenHash: null,
          passwordResetToken: null,
          passwordResetExpires: null,
        },
      });

      return {
        message: "Password changed successfully. Please log in again.",
      };
    },

    // ------------------------------------------
    // FORGOT PASSWORD
    // ------------------------------------------

    async forgotPassword(email: string) {
      const genericResponse = {
        message:
          "If an account exists with this email, a password reset link will be sent.",
      };

      if (!email) {
        return genericResponse;
      }

      const normalizedEmail = String(email).trim().toLowerCase();

      const customer = await strapi.db
        .query(CUSTOMER_UID)
        .findOne({
          where: { email: normalizedEmail },
        });

      if (!customer || !customer.isActive) {
        return genericResponse;
      }

      const resetToken = crypto.randomBytes(32).toString("hex");
      const hashedResetToken = hashToken(resetToken);

      const expiresAt = new Date(
        Date.now() + 30 * 60 * 1000
      ).toISOString();

      await strapi.db.query(CUSTOMER_UID).update({
        where: { id: customer.id },
        data: {
          passwordResetToken: hashedResetToken,
          passwordResetExpires: expiresAt,
        },
      });

      const frontendUrl = process.env.CUSTOMER_FRONTEND_URL;

      if (!frontendUrl) {
        await strapi.db.query(CUSTOMER_UID).update({
          where: { id: customer.id },
          data: {
            passwordResetToken: null,
            passwordResetExpires: null,
          },
        });

        throw new Error("CUSTOMER_FRONTEND_URL is not configured");
      }

      const resetUrl = `${frontendUrl}/#profile?resetToken=${resetToken}`;

      try {
        await strapi.plugin("email").service("email").send({
          to: customer.email,
          subject: "Reset your Sri Ayyappa Kshetram password",
          text: `Hello ${customer.fullName},

We received a request to reset your password.

Use the following link to reset your password:

${resetUrl}

This link expires in 30 minutes.

If you did not request this, please ignore this email.`,
          html: `
            <div style="font-family: Arial, sans-serif; line-height: 1.6;">
              <h2>Password Reset</h2>
              <p>Hello ${customer.fullName},</p>
              <p>We received a request to reset your password.</p>
              <p>
                <a href="${resetUrl}"
                   style="display:inline-block;padding:12px 20px;background:#9b6b22;color:#fff;text-decoration:none;border-radius:6px;">
                  Reset Password
                </a>
              </p>
              <p>This link expires in 30 minutes.</p>
              <p>If you did not request this, please ignore this email.</p>
              <p>Sri Ayyappa Kshetram</p>
            </div>
          `,
        });
      } catch (error) {
        await strapi.db.query(CUSTOMER_UID).update({
          where: { id: customer.id },
          data: {
            passwordResetToken: null,
            passwordResetExpires: null,
          },
        });

        strapi.log.error("Password reset email failed", error);

        throw new Error("Unable to send password reset email");
      }

      return genericResponse;
    },

    // ------------------------------------------
    // RESET PASSWORD
    // ------------------------------------------

    async resetPassword(
      token: string,
      newPassword: string,
      confirmPassword: string
    ) {
      if (!token || !newPassword || !confirmPassword) {
        throw new Error("All fields are required");
      }

      if (newPassword !== confirmPassword) {
        throw new Error("Passwords do not match");
      }

      if (newPassword.length < 8) {
        throw new Error("Password must contain at least 8 characters");
      }

      const hashedToken = hashToken(token);

      const customer = await strapi.db
        .query(CUSTOMER_UID)
        .findOne({
          where: {
            passwordResetToken: hashedToken,
          },
        });

      if (!customer || !customer.passwordResetExpires) {
        throw new Error("Invalid or expired password reset link");
      }

      if (
        new Date(customer.passwordResetExpires).getTime() <
        Date.now()
      ) {
        throw new Error("Password reset link has expired");
      }

      const hashedPassword = await bcrypt.hash(newPassword, 12);

      await strapi.db.query(CUSTOMER_UID).update({
        where: { id: customer.id },
        data: {
          password: hashedPassword,
          passwordResetToken: null,
          passwordResetExpires: null,
          refreshTokenHash: null,
        },
      });

      return {
        message: "Password reset successful. Please log in again.",
      };
    },
  })
);
