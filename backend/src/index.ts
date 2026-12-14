import { config } from "./config";
import { createApp } from "./app";
import { startJobs } from "./lib/jobs";

createApp().listen(config.port, () => {
  console.log(`CareConnect API running on http://localhost:${config.port} (${config.env})`);
  startJobs();
});
