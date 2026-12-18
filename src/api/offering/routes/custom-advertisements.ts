
export default {
  type: "content-api",
  routes: [
    {
      method: "GET",
      path: "/offerings/advertisements",
      handler: "api::offering.offering.advertisements",
      config: {
        auth: false,
      },
    },
  ],
};
