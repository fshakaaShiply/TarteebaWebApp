// PM2 process file for the staging/production server (spec §23.4).
// The deploy script uploads Next's standalone build to $WEB_ROOT/releases/<id>, points $WEB_ROOT/current at it and
// passes WEB_ROOT to PM2 (scripts/lib/web-target.sh). The path must be the link, not a release: PM2 remembers it.
const WEB_ROOT = process.env.WEB_ROOT || "/var/www/tarteeba/web";

module.exports = {
  apps: [
    {
      name: "tarteeba-web",
      cwd: `${WEB_ROOT}/current`,
      script: "server.js",
      instances: 2,
      exec_mode: "cluster",
      env: { NODE_ENV: "production", PORT: 3000, HOSTNAME: "127.0.0.1" },
      max_memory_restart: "600M",
      out_file: "/var/log/tarteeba/web.out.log",
      error_file: "/var/log/tarteeba/web.err.log",
    },
  ],
};
