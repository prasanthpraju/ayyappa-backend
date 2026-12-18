
import { factories } from "@strapi/strapi";

const UID = "api::offering.offering" as const;

function getIndiaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string") return false;

  const date = value.slice(0, 10);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;

  const parsed = new Date(`${date}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}

export default factories.createCoreController(
  UID,
  ({ strapi }) => ({
    async advertisements(ctx) {
      try {
        const today = getIndiaToday();

        // Fetch only published, active offerings with advertisements enabled.
        const offerings = await strapi.documents(UID).findMany({
          status: "published",
          filters: {
            isActive: true,
            showAdvertisement: true,
             availabilityType: "SPECIAL",
          },
          sort: ["sortOrder:asc", "createdAt:desc"],
          populate: {
            advertisementMedia: true,
            image: true,
          },
        });

        // Apply India-date validation before returning advertisements.
        const activeAdvertisements = offerings.filter((offering: any) => {
          if (!offering.isActive || !offering.showAdvertisement) {
            return false;
          }

          const startDate = offering.advertisementStartDate;
          const endDate = offering.advertisementEndDate;

          if (startDate) {
            if (!isValidDate(startDate)) return false;
            if (today < startDate.slice(0, 10)) return false;
          }

          if (endDate) {
            if (!isValidDate(endDate)) return false;
            if (today > endDate.slice(0, 10)) return false;
          }

          // An advertisement must have a media file.
          if (!offering.advertisementMedia?.url) {
            return false;
          }

          return true;
        });

        ctx.body = {
          success: true,
          date: today,
          count: activeAdvertisements.length,
          data: activeAdvertisements,
        };
      } catch (error: any) {
        strapi.log.error(
          "Unable to load offering advertisements:",
          error,
        );

        ctx.status = 500;
        ctx.body = {
          success: false,
          message: "Unable to load advertisements.",
        };
      }
    },
  }),
);
