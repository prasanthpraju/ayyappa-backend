
import type { StrapiApp } from "@strapi/strapi/admin";
import PaymentActions from "./components/PaymentActions";

export default {
  config: {
    locales: [],
  },

  register() {},

  bootstrap(app: StrapiApp) {
    app
      .getPlugin("content-manager")
      .injectComponent("editView", "right-links", {
        name: "payment-verification-actions",
        Component: PaymentActions,
      });
  },
};
