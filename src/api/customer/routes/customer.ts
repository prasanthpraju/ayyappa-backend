export default {
  routes: [
    {
      method: "POST",
      path: "/customers/register",
      handler: "customer.register",
      config: {
        auth: false,
      },
    },
    {
      method: "POST",
      path: "/customers/login",
      handler: "customer.login",
      config: {
        auth: false,
      },
    },
    {
      method: "GET",
      path: "/customers/me",
      handler: "customer.me",
      config: {
        auth: false,
      },
    },
    {
      method: "PUT",
      path: "/customers/me",
      handler: "customer.updateProfile",
      config: {
        auth: false,
      },
    },
    {
      method: "POST",
      path: "/customers/refresh",
      handler: "customer.refresh",
      config: {
        auth: false,
      },
    },
    {
      method: "POST",
      path: "/customers/logout",
      handler: "customer.logout",
      config: {
        auth: false,
      },
    },
    {
      method: "POST",
      path: "/customers/forgot-password",
      handler: "customer.forgotPassword",
      config: {
        auth: false,
      },
    },

    {
      method: "GET",
      path: "/customers/check-email",
      handler: "customer.checkEmail",
      config: {
        auth: false,
      },
    },
    {
      method: "POST",
      path: "/customers/change-password",
      handler: "customer.changePassword",
      config: {
        auth: false,
      },
    },
    {
      method: "POST",
      path: "/customers/reset-password",
      handler: "customer.resetPassword",
      config: {
        auth: false,
      },
    },
  ],
};
