import { createSecureServer } from "node:http2";
import { once } from "node:events";
import { createOwnedBrowserEnvironment } from "../../../../../../test-support/createOwnedBrowserEnvironment";
import { launchDemoBrowser } from "../../launchDemoBrowser";
import { runCommand } from "../../runCommand";

// Reports the protocol the recording browser agrees on with a server that prefers HTTP/2, as the managed Caddy does.
await runCommand(
  "openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out certificate.pem -days 1 -subj /CN=localhost".split(
    " ",
  ),
);
const server = createSecureServer(
  { allowHTTP1: true, key: await Bun.file("key.pem").text(), cert: await Bun.file("certificate.pem").text() },
  (_, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end("<!doctype html><title>Protocol</title>");
  },
);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await launchDemoBrowser(await createOwnedBrowserEnvironment(process.cwd()));
try {
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The server has no port");
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  await page.goto(`https://localhost:${address.port}/`);
  console.log(await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.toJSON().nextHopProtocol));
} finally {
  await browser.close();
  server.close();
}
