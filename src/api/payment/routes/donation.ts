export default {
  routes: [
    {
      method: "POST",
      path: "/payments/donations/submit",
      handler: "api::payment.payment.submitDonation",
      config: {
        auth: false,
      },
    },
  ],
};