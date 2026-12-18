export default {
  routes: [
    {
      method: "GET",
      path: "/donations/my-donations",
      handler: "api::donation.donation.myDonations",
      config: {
        auth: false,
      },
    },
  ],
};