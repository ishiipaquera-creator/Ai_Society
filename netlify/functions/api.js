const serverless = require("serverless-http");
const app = require("../../server");

const baseHandler = serverless(app);

exports.handler = async (event, context) => {
  // Normalize event.path so Express always receives a /api/... or /.netlify/functions/api/... path
  if (event && typeof event.path === "string") {
    if (
      !event.path.startsWith("/api/") &&
      event.path !== "/api" &&
      !event.path.startsWith("/.netlify/functions/api")
    ) {
      const suffix = event.path.startsWith("/") ? event.path : "/" + event.path;
      event = { ...event, path: "/api" + suffix };
    }
  }
  return baseHandler(event, context);
};
