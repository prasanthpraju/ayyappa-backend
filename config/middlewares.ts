import type { Core } from "@strapi/strapi";

const config: Core.Config.Middlewares = [
  "strapi::logger",
  "strapi::errors",
  "strapi::security",

  {
    name: "strapi::cors",
    config: {
      enabled: true,

      origin: [
        "https://api.sriayyappakshetram.com",
        "https://sriayyappakshetram.com",
        "https://www.sriayyappakshetram.com",

        "http://192.168.1.9:3000",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
      ],

      credentials: true,

      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],

      headers: ["Content-Type", "Authorization", "Origin", "Accept"],

      keepHeaderOnError: true,
    },
  },

  "strapi::poweredBy",
  "strapi::query",
  "strapi::body",
  "strapi::session",
  "strapi::favicon",
  "strapi::public",
];

export default config;
