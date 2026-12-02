import "server-only";
import { createPrivateKey } from "node:crypto";
import { TrackerError } from "./errors";

export function normalizePrivateKey(value: string): string {
  let key = value.trim();
  const quote = key[0];
  if ((quote === '"' || quote === "'") && key.at(-1) === quote) {
    key = key.slice(1, -1).trim();
  }
  key = key.replace(/\\n/g, "\n").replace(/\r\n?/g, "\n").trim();

  try {
    if (!key.startsWith("-----BEGIN PRIVATE KEY-----") || createPrivateKey(key).asymmetricKeyType !== "rsa") {
      throw new Error("Invalid service-account key");
    }
  } catch {
    // Key-parser exceptions can include input details. Only expose this static
    // setup error, never the original exception or the credential value.
    throw new TrackerError("The Google Sheets private key could not be read. Please check the service-account key in the connection settings.", "CONFIGURATION_INVALID", 503);
  }
  return key;
}
