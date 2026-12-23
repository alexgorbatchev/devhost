import type { InstallPlatform } from "./types";

// The commands that install the latest release and start its proxy, without a version number to keep up to date.
export function createInstallCommand(platform: InstallPlatform): string {
  const caddySteps = [
    "devhost caddy download",
    ...(platform.startsWith("linux") ? ["devhost caddy privileged-ports"] : []),
    "devhost caddy start",
  ];
  return [
    "tag=$(curl -fsSLI -o /dev/null -w '%{url_effective}' https://github.com/alexgorbatchev/devhost/releases/latest | sed 's#.*/##')",
    `curl -fsSL "https://github.com/alexgorbatchev/devhost/releases/download/$tag/devhost-$tag-${platform}.tar.gz" | tar -xz`,
    `sudo install "devhost-$tag-${platform}/devhost" /usr/local/bin/devhost`,
    caddySteps.join(" && "),
  ].join("\n");
}
