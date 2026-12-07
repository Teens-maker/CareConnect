import { config } from "./config";
import { createApp } from "./app";

createApp().listen(config.port, () => {
  console.log(`CareConnect API running on http://localhost:${config.port} (${config.env})`);
});
