import { Utils } from "electrobun/main";
import { instanceDirectory, runSingleInstance } from "./single-instance";

try {
  const primary = await runSingleInstance(instanceDirectory(), async () => (await import("./index")).reopenMainWindow);
  if (!primary) Utils.quit();
} catch (error) {
  console.error("Could not open CAC SSL Relay:", error);
  Utils.quit(1);
}
