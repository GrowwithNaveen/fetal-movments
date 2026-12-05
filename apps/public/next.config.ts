import { trackerNextConfig } from "../../config/next";
const config = trackerNextConfig(__dirname);
// Isolated local browser-test output; authentication logic is identical.
if (process.env.MOVEMENT_ACCOUNT_TEST_BUILD === "1") config.distDir = ".next/account-test";
export default config;
