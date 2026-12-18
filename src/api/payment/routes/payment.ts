
export default {
  type: "content-api",
  routes: [
    // Customer submits payment proof
    {
      method: "POST",
      path: "/payments/submit",
      handler: "api::payment.payment.submit",
      config: {
        auth: false,
      },
    },

    // Customer views their payment history
    {
      method: "GET",
      path: "/payments/my-payments",
      handler: "api::payment.payment.myPayments",
      config: {
        auth: false,
      },
    },

    // Customer updates payment proof
    {
      method: "PUT",
      path: "/payments/:documentId/proof",
      handler: "api::payment.payment.updateProof",
      config: {
        auth: false,
      },
    },
  ],
};
