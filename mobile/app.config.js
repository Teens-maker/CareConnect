// Adds Firebase (needed for Android notifications) only when google-services.json is in
// this folder, so builds keep working before Firebase is set up.
// Everything else lives in app.json.
const fs = require("fs");
const path = require("path");

module.exports = ({ config }) => {
  const firebase = path.join(__dirname, "google-services.json");
  if (!fs.existsSync(firebase)) return config;
  return { ...config, android: { ...config.android, googleServicesFile: "./google-services.json" } };
};
