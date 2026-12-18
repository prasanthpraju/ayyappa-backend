export default {
  type: "content-api" as const,
  routes: [
    {
      method: "GET" as const,
      path: "/payments",
      handler: "api::payment.payment.adminPayments",
      config: {
        auth: false,
      },
    },
    {
      method: "POST" as const,
      path: "/payments/:documentId/approve",
      handler: "api::payment.payment.approve",
      config: {
        auth: false,
      },
    },
    {
      method: "POST" as const,
      path: "/payments/:documentId/reject",
      handler: "api::payment.payment.reject",
      config: {
        auth: false,
      },
    },
  ],
};