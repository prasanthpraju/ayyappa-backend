import { factories } from "@strapi/strapi";
import { randomInt } from "node:crypto";

const BOOKING = "api::booking.booking" as const;
const BOOKING_ITEM = "api::booking-item.booking-item" as const;
const OFFERING = "api::offering.offering" as const;
const NAKSHATRA = "api::nakshatra.nakshatra" as const;

type BookingInput = {
  bookingDate: string;
  devoteeName: string;
  devoteePhone?: string;
  items: Array<{
    offeringDocumentId: string;
    nakshatraDocumentId: string;
  }>;
};

type Customer = {
  id: number;
  email?: string;
};

function makeBookingNumber() {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date())
    .replace(/-/g, "");

  return `SAK-${date}-${randomInt(100000, 999999)}`;
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

function getIndiaToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getActiveSpecialDates(
  rawDates: unknown,
  indiaToday: string,
): string[] {
  if (!Array.isArray(rawDates)) return [];

  return Array.from(
    new Set(
      rawDates
        .map((date) =>
          String(date ?? "")
            .trim()
            .slice(0, 10),
        )
        .filter((date) => isValidDate(date) && date >= indiaToday),
    ),
  ).sort();
}

export default factories.createCoreService(BOOKING, ({ strapi }) => ({
  async submitBooking(input: BookingInput, customer: Customer) {
    if (!input || typeof input !== "object") {
      throw new Error("Invalid booking details.");
    }

    if (!customer?.id) {
      throw new Error("Customer authentication is required.");
    }

    const customerId = Number(customer.id);

    if (!Number.isInteger(customerId) || customerId <= 0) {
      throw new Error("Invalid customer account.");
    }

    const bookingDate = String(input.bookingDate || "").trim();
    const devoteeName = String(input.devoteeName || "").trim();
    const devoteePhone = String(input.devoteePhone || "").trim();
    const indiaToday = getIndiaToday();

    if (!isValidDate(bookingDate)) {
      throw new Error("Please select a valid booking date.");
    }

    if (bookingDate < indiaToday) {
      throw new Error("Past dates cannot be booked.");
    }

    if (!devoteeName || devoteeName.length > 150) {
      throw new Error("Please enter a valid devotee name.");
    }

    if (devoteePhone && !/^[+\d\s()-]{7,20}$/.test(devoteePhone)) {
      throw new Error("Please enter a valid phone number.");
    }

    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new Error("Please select at least one pooja.");
    }

    const normalizedItems = input.items.map((item) => ({
      offeringDocumentId: String(item?.offeringDocumentId || "").trim(),
      nakshatraDocumentId: String(item?.nakshatraDocumentId || "").trim(),
    }));

    if (
      normalizedItems.some(
        (item) => !item.offeringDocumentId || !item.nakshatraDocumentId,
      )
    ) {
      throw new Error("Every pooja must have an offering and Nakshatra.");
    }

    const offeringIds = normalizedItems.map((item) => item.offeringDocumentId);

    if (new Set(offeringIds).size !== offeringIds.length) {
      throw new Error("A pooja can only be selected once per booking.");
    }

    const booking = await strapi.db.transaction(async () => {
      const preparedItems: Array<{
        offering: any;
        nakshatra: any;
        offeringName: string;
        unitPrice: number;
      }> = [];

      let totalAmount = 0;

      // Validate offerings and Nakshatras.
      for (const item of normalizedItems) {
        const offering = await strapi.documents(OFFERING).findOne({
          documentId: item.offeringDocumentId,
          status: "published",
        });

        if (!offering || !offering.isActive) {
          throw new Error("One of the selected poojas is unavailable.");
        }

        // Minimum advance booking validation
        const advanceBookingDays = Number(offering.advanceBookingDays ?? 0);

        if (!Number.isInteger(advanceBookingDays) || advanceBookingDays < 0) {
          throw new Error(
            `Invalid advance booking configuration for ${offering.name}.`,
          );
        }

        if (!Number.isInteger(advanceBookingDays) || advanceBookingDays < 0) {
          throw new Error(
            `Invalid advance booking configuration for ${offering.name}.`,
          );
        }

        const [year, month, day] = indiaToday.split("-").map(Number);

        const minimumDate = new Date(
          Date.UTC(year, month - 1, day + advanceBookingDays + 1),
        );

        const minimumBookingDate = [
          minimumDate.getUTCFullYear(),
          String(minimumDate.getUTCMonth() + 1).padStart(2, "0"),
          String(minimumDate.getUTCDate()).padStart(2, "0"),
        ].join("-");

        if (bookingDate < minimumBookingDate) {
          throw new Error(
            `${offering.name} must be booked at least ${advanceBookingDays} days in advance. Earliest available date is ${minimumBookingDate}.`,
          );
        }

        const offeringName = String(offering.name || "").trim();

        if (!offeringName) {
          throw new Error("One of the selected poojas has an invalid name.");
        }

        const nakshatra = await strapi.documents(NAKSHATRA).findOne({
          documentId: item.nakshatraDocumentId,
        });

        if (!nakshatra || !nakshatra.isActive) {
          throw new Error("One of the selected Nakshatras is unavailable.");
        }

        const availabilityType = offering.availabilityType || "DAILY";

        if (!["DAILY", "SPECIAL"].includes(availabilityType)) {
          throw new Error(`Invalid availability for ${offering.name}.`);
        }

        if (availabilityType === "SPECIAL") {
          const activeSpecialDates = getActiveSpecialDates(
            offering.specialDates,
            indiaToday,
          );

          // Enforce configured special dates only while at least one event date
          // is still active (>= today in IST). Once expired, allow normal booking.
          if (
            activeSpecialDates.length > 0 &&
            !activeSpecialDates.includes(bookingDate)
          ) {
            throw new Error(
              `${offering.name} is not available on ${bookingDate}.`,
            );
          }
        }

        const unitPrice = Number(offering.price);

        if (!Number.isFinite(unitPrice) || unitPrice < 0) {
          throw new Error(`Invalid price for ${offering.name}.`);
        }

        totalAmount += unitPrice;

        preparedItems.push({
          offering,
          nakshatra,
          offeringName,
          unitPrice,
        });
      }

      // Create booking.
      const createdBooking = await strapi.documents(BOOKING).create({
        data: {
          bookingNumber: makeBookingNumber(),
          bookingDate,
          devoteeName,
          ...(devoteePhone ? { devoteePhone } : {}),
          bookingStatus: "PENDING",
          totalAmount,
          customerId,
        },
      });

      // Create booking items.
      for (const item of preparedItems) {
        await strapi.documents(BOOKING_ITEM).create({
          data: {
            offeringName: item.offeringName,
            unitPrice: item.unitPrice,
            lineTotal: item.unitPrice,
            offering: {
              documentId: item.offering.documentId,
            },
            nakshatra: {
              documentId: item.nakshatra.documentId,
            },
            booking: {
              documentId: createdBooking.documentId,
            },
          },
        });
      }

      // Return complete booking details.
      return await strapi.documents(BOOKING).findOne({
        documentId: createdBooking.documentId,
        populate: {
          items: {
            populate: {
              offering: true,
              nakshatra: true,
            },
          },
        },
      });
    });

    if (!booking) {
      throw new Error("Booking was created but could not be retrieved.");
    }

    strapi.log.info(
      `[BOOKING] ${booking.bookingNumber} created. PENDING. No email sent.`,
    );

    return booking;
  },

  // Cancel booking.
  async cancelBooking(documentId: string) {
    if (!documentId) {
      throw new Error("Booking document ID is required.");
    }

    const booking = await strapi.documents(BOOKING).findOne({
      documentId,
    });

    if (!booking) {
      throw new Error("Booking not found.");
    }

    if (booking.bookingStatus === "CANCELLED") {
      throw new Error("This booking is already cancelled.");
    }

    if (booking.bookingStatus === "COMPLETED") {
      throw new Error("Completed bookings cannot be cancelled.");
    }

    await strapi.documents(BOOKING).update({
      documentId,
      data: {
        bookingStatus: "CANCELLED",
      },
    });

    return {
      success: true,
      message: "Booking cancelled successfully.",
      bookingNumber: booking.bookingNumber,
    };
  },
}));
