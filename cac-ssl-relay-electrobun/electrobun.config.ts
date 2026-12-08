import type { ElectrobunConfig } from "electrobun";

export default {
  app: {
    name: "CAC SSL Relay",
    identifier: "com.moesol.cac.sslrelay",
    version: "0.2.2",
  },
  scripts: { postBuild: "scripts/windows-taskbar-icon.ts" },
  build: {
    mainProcess: "bun",
    bun: { entrypoint: "src/bun/launch.ts", external: ["koffi"] },
    views: {
      mainview: { entrypoint: "src/mainview/index.ts" },
    },
    copy: {
      "src/mainview/index.html": "views/mainview/index.html",
      "src/mainview/index.css": "views/mainview/index.css",
      "node_modules/koffi": "node_modules/koffi",
    },
    mac: { bundleCEF: false, icons: "assets/icon.iconset" },
    linux: { bundleCEF: false, icon: "assets/icon.png" },
    win: { bundleCEF: false, icon: "assets/icon.ico" },
  },
} satisfies ElectrobunConfig;
