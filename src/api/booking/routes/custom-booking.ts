
export default {
  type: "content-api",
  routes: [
    {
      method: "POST",
      path: "/bookings/submit",
      handler: "api::booking.booking.submit",
      config: {
        auth: false,
      },
    },
    {
      method: "PUT",
      path: "/bookings/:documentId/cancel",
      handler: "api::booking.booking.cancel",
      config: {
        auth: false,
      },
    },
  ],
};
