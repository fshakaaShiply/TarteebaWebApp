// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apiOrigin } from "../src/lib/server/apiProxy";
import { readImgOrigins } from "../src/lib/server/csp";

/*
 * scripts/deploy-web.sh and scripts/rollback-web.sh against a server that is a folder. The scripts run for real in a
 * temporary git repository with its own "origin"; ssh and scp work on that folder, and gh, pnpm, pm2, curl, sudo and
 * sleep are stand-ins that write down how they were called. Nothing here can reach a real server.
 */

const STUBS: Record<string, string> = {
  // Drops ssh's options and its host, then runs the command the way sshd does: as one line for the login shell.
  ssh: `while [ $# -gt 0 ]; do case "$1" in -o|-i|-l) shift 2 ;; -*) shift ;; *) host="$1"; shift; break ;; esac; done
echo "ssh $host" >> "$LOG"; [ -z "\${FAIL_SSH:-}" ] || exit 255
exec bash -c "$*"`,
  scp: `echo "scp $*" >> "$LOG"; args=("$@"); from="\${args[-2]}"; cp "\${from#*:}" "\${args[-1]}"`,
  gh: `echo "gh $*" >> "$LOG"; [ "\${GH_STATE:-success}" != broken ] || exit 1; echo "\${GH_STATE:-success}"`,
  pnpm: `echo "pnpm $* env=\${NEXT_PUBLIC_APP_ENV:-} release=\${SENTRY_RELEASE:-}" >> "$LOG"
[ "$1" = build ] || exit 0
[ -z "\${FAIL_BUILD:-}" ] || exit 1
id="build$RANDOM$RANDOM"
mkdir -p .next/static/chunks ".next/static/$id" .next/standalone/.next; echo js > .next/static/chunks/a.js; echo server > .next/standalone/server.js
printf '%s' "$id" > .next/standalone/.next/BUILD_ID; echo js > ".next/static/$id/_buildManifest.js"
cp .env.production .next/standalone/.env.production`,
  // Knows the app once it was started, by the folder its config named then; a start or reload runs the release that
  // folder points at.
  pm2: `echo "pm2 $* in $(basename "$(pwd -P)")" >> "$LOG"
case "$1" in
  describe) [ -f "$PM2/cwd" ]; exit ;;
  start) node -p 'require(process.argv[1]).apps[0].cwd' "$PWD/$2" > "$PM2/cwd" ;;
  reload) [ -z "\${FAIL_PM2:-}" ] || exit 1 ;;
  *) exit 0 ;;
esac && readlink -f "$(cat "$PM2/cwd")" > "$PM2/runs"`,
  sudo: `echo "sudo $*" >> "$LOG"`,
  sleep: `exit 0`,
  curl: `url="\${!#}"; echo "curl $url" >> "$LOG"
case "$url" in
  http://127.0.0.1:3000/_next/static/*) [ -f "$(cat "$PM2/runs")/.next/static/\${url#*/_next/static/}" ] ;;
  http://127.0.0.1:3000/admin/login) [ -z "\${FAIL_LOCAL:-}" ] ;;
  https://*/admin/login) [ -z "\${FAIL_SITE:-}" ] || exit 22; echo "admin login 200" ;;
  */backend/api/v1/public/health) printf '%s\\n%s' "\${HEALTH_BODY:-{\\"service\\":\\"tarteeba-api\\"\\}}" "\${HEALTH_CODE:-200}" ;;
  *) exit 7 ;;
esac`,
};

const ENV_FILE = `NEXT_PUBLIC_API_URL=https://api.example.test/api
API_INTERNAL_URL="http://127.0.0.1:8081" # the loopback listener
CSP_IMG_ORIGINS=https://api.example.test
`;

let root: string;
let repo: string;
let web: string;
let log: string;
let pm2: string;

function write(path: string, text: string, mode?: number) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  if (mode) chmodSync(path, mode);
}

function git(...args: string[]): string {
  const run = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", env: gitEnv() });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
  return run.stdout.trim();
}

function gitEnv(): NodeJS.ProcessEnv {
  const who = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.test", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.test" };
  return { ...process.env, ...who, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
}

type Options = { env?: Record<string, string>; input?: string };

function run(script: string, args: string[], { env = {}, input = "" }: Options = {}) {
  const clean = Object.fromEntries(Object.entries(gitEnv()).filter(([key]) => !/^(TARGET|RELEASE|DEPLOY_|WEB_|SENTRY_|NEXT_|TARTEEBA_)/.test(key)));
  const result = spawnSync("bash", [join(repo, "scripts", script), ...args], {
    encoding: "utf8",
    input,
    env: { ...clean, PATH: `${join(root, "bin")}:${process.env.PATH}`, TMPDIR: join(root, "tmp"), LOG: log, PM2: pm2, TARTEEBA_ENV_DIR: join(root, "env"), ...env } as unknown as NodeJS.ProcessEnv,
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}`, calls: existsSync(log) ? readFileSync(log, "utf8") : "" };
}
const deploy = (args: string[] = ["TARGET=staging"], options?: Options) => run("deploy-web.sh", args, options);
const rollback = (args: string[], options?: Options) => run("rollback-web.sh", args, options);

/** A release on the "server"; `mark` is the text of its .activated file, null for one that never passed its checks. */
function release(name: string, mark: string | null = `${name.slice(15)} 2026-12-01T00:00:00Z ci=success`) {
  write(join(web, "releases", name, "server.js"), "server");
  write(join(web, "releases", name, "REVISION"), `${name.slice(15)}\n`);
  write(join(web, "releases", name, ".next/BUILD_ID"), name);
  write(join(web, "releases", name, ".next/static", name, "_buildManifest.js"), "js");
  if (mark !== null) write(join(web, "releases", name, ".activated"), `${mark}\n`);
  return name;
}
function makeLive(name: string) {
  rmSync(join(web, "current"), { force: true });
  symlinkSync(join(web, "releases", name), join(web, "current"));
}
const live = () => basename(readlinkSync(join(web, "current")));
const releases = () => readdirSync(join(web, "releases")).sort();

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "deploy-web-")));
  repo = join(root, "repo");
  web = join(root, "web");
  log = join(root, "calls.log");
  pm2 = join(root, "pm2");
  for (const [name, body] of Object.entries(STUBS)) write(join(root, "bin", name), `#!/usr/bin/env bash\n${body}\n`, 0o755);
  mkdirSync(join(root, "tmp"));
  mkdirSync(join(web, "releases"), { recursive: true });
  write(join(web, "shared", ".env.production"), ENV_FILE);
  write(join(pm2, "cwd"), join(web, "current"));
  for (const target of ["staging", "production"]) {
    write(join(root, "env", `${target}.env`), `# ${target}\nDEPLOY_HOST=${target}.example.test\nDEPLOY_USER=deployer\nWEB_HOST=web.${target}.example.test\nWEB_ROOT=${web}\n`);
  }

  cpSync(join(import.meta.dirname, "..", "scripts"), join(repo, "scripts"), { recursive: true });
  cpSync(join(import.meta.dirname, "..", "ecosystem.config.cjs"), join(repo, "ecosystem.config.cjs"));
  write(join(repo, "public", "mark.svg"), "<svg/>");
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "one");
  spawnSync("git", ["init", "-q", "--bare", join(root, "origin.git")]);
  git("remote", "add", "origin", join(root, "origin.git"));
  git("push", "-q", "origin", "main");
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const sha = () => git("rev-parse", "--short", "HEAD");
function tagRelease(tag = "v1.0.0") {
  git("tag", "-a", tag, "-m", tag);
  git("push", "-q", "origin", tag);
}

describe("deploy-web.sh: where to", () => {
  it.each([
    [[], "TARGET is not set"],
    [["TARGET=live"], "unknown TARGET 'live'"],
    [["TARGET=staging", "--force"], "unknown argument: --force"],
    [["TARGET=staging", "HOST=x"], "unknown argument: HOST=x"],
    [["TARGET=staging", "HEAD", "main"], "more than one git ref"],
    [["TARGET=staging", "no-such-ref"], "no commit 'no-such-ref'"],
  ])("refuses %j", (args, message) => {
    const { status, out, calls } = deploy(args);
    expect(status).toBe(1);
    expect(out).toContain(message);
    expect(calls).toBe("");
  });

  it("has no default server: without a target file or the environment it stops", () => {
    rmSync(join(root, "env"), { recursive: true });
    const { status, out, calls } = deploy();
    expect(status).toBe(1);
    expect(out).toContain("DEPLOY_HOST is not set for TARGET=staging");
    expect(calls).toBe("");
  });

  it("takes the server from the environment while the API repository has no target files", () => {
    rmSync(join(root, "env"), { recursive: true });
    const env = { DEPLOY_HOST: "box.example.test", DEPLOY_USER: "deployer", WEB_HOST: "web.example.test", WEB_ROOT: web };
    const { status, calls } = deploy(["TARGET=staging"], { env });
    expect(status).toBe(0);
    expect(calls).toContain("ssh deployer@box.example.test");
    expect(calls).toContain("curl https://web.example.test/admin/login");
  });

  it("stops when the shell still names another server than the target file", () => {
    const { status, out, calls } = deploy(["TARGET=production"], { env: { DEPLOY_HOST: "staging.example.test" } });
    expect(status).toBe(1);
    expect(out).toContain("DEPLOY_HOST is 'staging.example.test' in the environment but 'production.example.test'");
    expect(calls).toBe("");
  });

  it("takes production's server from its target file only, so staging's in the shell never gets a production release", () => {
    const staging = { DEPLOY_HOST: "staging.example.test", DEPLOY_USER: "deployer", WEB_HOST: "web.staging.example.test", WEB_ROOT: web };
    tagRelease();
    const refused = (message: string, env: Record<string, string> = staging) => {
      for (const script of [deploy, rollback]) {
        const { status, out, calls } = script(["TARGET=production"], { env, input: "v1.0.0\n" });
        expect(status).toBe(1);
        expect(out).toContain(message);
        expect(calls).toBe("");
      }
    };
    const file = join(root, "env", "production.env");
    rmSync(file);
    refused(`DEPLOY_HOST is not set in ${file}`);
    write(file, "DEPLOY_HOST=\nDEPLOY_USER=deployer\nWEB_HOST=web.production.example.test\n");
    refused(`DEPLOY_HOST is not set in ${file}`);
    write(file, "DEPLOY_HOST=production.example.test\nDEPLOY_USER=deployer\n");
    refused(`WEB_HOST is not set in ${file}`, { WEB_HOST: staging.WEB_HOST });
    write(file, "DEPLOY_HOST=production.example.test\nDEPLOY_USER=deployer\nWEB_HOST=web.production.example.test\n");
    refused(`WEB_ROOT is '${web}' in the environment but '/var/www/tarteeba/web'`, { WEB_ROOT: web });
  });

  it("refuses an address that could end up as a command on the server", () => {
    write(join(root, "env", "staging.env"), "DEPLOY_HOST=a.test;reboot\nDEPLOY_USER=deployer\nWEB_HOST=w.test\n");
    const { status, out, calls } = deploy();
    expect(status).toBe(1);
    expect(out).toContain("DEPLOY_HOST has characters an address cannot have");
    expect(calls).toBe("");
  });
});

describe("deploy-web.sh: staging", () => {
  it("builds, uploads, activates, checks and marks the release", () => {
    const { status, out, calls } = deploy();
    expect(out).toContain(`deployed ${live()} (${sha()}) to staging`);
    expect(status).toBe(0);

    const dir = join(web, "releases", live());
    expect(live()).toMatch(new RegExp(`^\\d{14}-${sha()}$`));
    expect(readFileSync(join(dir, "server.js"), "utf8")).toBe("server\n");
    expect(existsSync(join(dir, ".next/static/chunks/a.js"))).toBe(true);
    expect(existsSync(join(dir, "public/mark.svg"))).toBe(true);
    expect(existsSync(join(dir, "ecosystem.config.cjs"))).toBe(true);
    expect(readFileSync(join(dir, ".env.production"), "utf8")).toBe(ENV_FILE);
    expect(readFileSync(join(dir, "REVISION"), "utf8").trim()).toBe(sha());
    expect(readFileSync(join(dir, ".activated"), "utf8")).toMatch(new RegExp(`^${sha()} \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ ci=success\\n$`));
    expect(statSync(join(dir, "server.js")).mode & 0o777).toBe(0o644);

    expect(calls).toContain(`--commit ${git("rev-parse", "HEAD")} --workflow CI`);
    expect(calls).toContain(`pnpm build env=staging release=${sha()}`);
    expect(calls).toContain(`pm2 reload ecosystem.config.cjs --update-env in ${live()}`);
    expect(calls).toContain("sudo /usr/local/sbin/tarteeba-activate web");
    expect(calls).toContain("curl https://web.staging.example.test/admin/login");
    expect(calls).toContain("curl https://web.staging.example.test/backend/api/v1/public/health");
    expect(existsSync(join(dir, ".unchecked"))).toBe(false);
    // Nothing of the build (with the server's settings) stays on the machine that deployed.
    expect(readdirSync(join(root, "tmp"))).toEqual([]);
  });

  it("starts the app on a server where PM2 does not know it yet, in the folder of WEB_ROOT", () => {
    rmSync(join(pm2, "cwd"));
    const { status, calls } = deploy();
    expect(status).toBe(0);
    expect(calls).toContain(`pm2 start ecosystem.config.cjs in ${live()}\npm2 save in ${live()}`);
    expect(calls).not.toContain("pm2 reload");
    expect(readFileSync(join(pm2, "cwd"), "utf8").trim()).toBe(join(web, "current"));
    expect(existsSync(join(web, "current", ".activated"))).toBe(true);
  });

  it("runs from /var/www/tarteeba/web when PM2 gets no WEB_ROOT", () => {
    const { WEB_ROOT: _, ...env } = process.env;
    const { stdout } = spawnSync("node", ["-p", "require(process.argv[1]).apps[0].cwd", join(repo, "ecosystem.config.cjs")], { encoding: "utf8", env });
    expect(stdout.trim()).toBe("/var/www/tarteeba/web/current");
  });

  it("deploys the commit it was given, not the files that happen to lie around", () => {
    write(join(repo, "public", "mark.svg"), "<svg>changed</svg>");
    const first = git("rev-parse", "HEAD");
    git("commit", "-q", "--allow-empty", "-m", "two");
    expect(deploy(["TARGET=staging", first]).status).toBe(0);
    expect(live()).toContain(first.slice(0, 7));
    expect(readFileSync(join(web, "releases", live(), "public/mark.svg"), "utf8")).toBe("<svg/>");
  });

  it.each(["failure", "cancelled", "in_progress", "missing"])("refuses a commit whose CI run is '%s'", (state) => {
    const { status, out } = deploy(undefined, { env: { GH_STATE: state } });
    expect(status).toBe(1);
    expect(out).toContain(`the latest CI run of ${sha()} is '${state}'`);
    expect(releases()).toEqual([]);
  });

  it("refuses when gh cannot answer, and goes on with --skip-ci-check, which it says and notes", () => {
    expect(deploy(undefined, { env: { GH_STATE: "broken" } }).out).toContain("gh could not read the CI runs");
    rmSync(log);
    const { status, out, calls } = deploy(["TARGET=staging", "--skip-ci-check"], { env: { GH_STATE: "broken" } });
    expect(status).toBe(0);
    expect(out).toContain(`warning: CI check skipped for ${sha()}`);
    expect(calls).not.toContain("gh ");
    expect(readFileSync(join(web, "current", ".activated"), "utf8")).toContain("ci=skipped");
  });

  it("warns about a public API_INTERNAL_URL and a missing CSP_IMG_ORIGINS, and deploys", () => {
    write(join(web, "shared", ".env.production"), "API_INTERNAL_URL=https://api.example.test\n");
    const { status, out } = deploy();
    expect(status).toBe(0);
    expect(out).toContain("warning: API_INTERNAL_URL points at api.example.test, not a loopback or private address");
    expect(out).toContain("warning: CSP_IMG_ORIGINS is not set");
  });

  it.each(["http://127.0.0.1:8081", "http://localhost:8081", "http://[::1]:8081", "http://10.0.0.4:8081", "http://172.20.1.1", "'http://192.168.1.4:8081'"])("says nothing about API_INTERNAL_URL=%s", (url) => {
    write(join(web, "shared", ".env.production"), `API_INTERNAL_URL=${url}\nCSP_IMG_ORIGINS=https://api.example.test\n`);
    const { status, out } = deploy();
    expect(status).toBe(0);
    expect(out).not.toContain("warning");
  });

  it.each(["http://127.0.0.1:8081/api", "http://127.0.0.1:8081?x=1", "http://127.0.0.1:8081#x", "http://127.0.0.1:port", "http://", "127.0.0.1:8081", "ftp://127.0.0.1:8081"])(
    "stops before the build with API_INTERNAL_URL=%s, which the app refuses to start with",
    (url) => {
      expect(() => apiOrigin({ NODE_ENV: "production", API_INTERNAL_URL: url })).toThrow();
      write(join(web, "shared", ".env.production"), `API_INTERNAL_URL=${url}\nCSP_IMG_ORIGINS=https://api.example.test\n`);
      const { status, out, calls } = deploy();
      expect(status).toBe(1);
      expect(out).toContain(`is not an http(s) origin without a path: ${url}.`);
      expect(calls).not.toContain("pnpm");
      expect(releases()).toEqual([]);
    },
  );

  it.each([
    ["tarteeba-api.example.test", "(tarteeba-api.example.test)"],
    ["https://api.example.test, bucket.example.test,//c.test", "(bucket.example.test, //c.test)"],
    ["https://", "(https://)"],
    [" , ", "CSP_IMG_ORIGINS is not set"],
  ])("warns about CSP_IMG_ORIGINS=%s, of which the app's policy leaves something out", (value, message) => {
    const { origins, ignored } = readImgOrigins({ NODE_ENV: "production", CSP_IMG_ORIGINS: value });
    expect(origins.length === 0 || ignored.length > 0).toBe(true);
    write(join(web, "shared", ".env.production"), `API_INTERNAL_URL=http://127.0.0.1:8081\nCSP_IMG_ORIGINS=${value}\n`);
    const { status, out } = deploy();
    expect(status).toBe(0);
    expect(out).toContain("warning: CSP_IMG_ORIGINS");
    expect(out).toContain(message);
  });

  it("says nothing about a list of origins the app's policy takes whole", () => {
    const value = "https://api.example.test, http://10.0.0.4:9000/photos ,https://*.bucket.example.test,";
    expect(readImgOrigins({ NODE_ENV: "production", CSP_IMG_ORIGINS: value })).toMatchObject({ origins: { length: 3 }, ignored: [] });
    write(join(web, "shared", ".env.production"), `API_INTERNAL_URL=http://127.0.0.1:8081/\nCSP_IMG_ORIGINS=${value}\n`);
    const { status, out } = deploy();
    expect(status).toBe(0);
    expect(out).not.toContain("warning");
  });

  it("stops before the build without an API_INTERNAL_URL, and with a Sentry token in the server's file", () => {
    write(join(web, "shared", ".env.production"), "#API_INTERNAL_URL=http://127.0.0.1:8081\nAPI_INTERNAL_URL=\n");
    expect(deploy().out).toContain("API_INTERNAL_URL is missing from");
    write(join(web, "shared", ".env.production"), `${ENV_FILE}SENTRY_AUTH_TOKEN=sntrys_never_printed\n`);
    const { status, out, calls } = deploy();
    expect(status).toBe(1);
    expect(out).toContain("SENTRY_AUTH_TOKEN is in");
    expect(out).not.toContain("sntrys_never_printed");
    expect(calls).not.toContain("pnpm");
    expect(releases()).toEqual([]);
  });
});

describe("deploy-web.sh: when something fails", () => {
  const OLD = "20261201000000-aaaaaaa";
  beforeEach(() => {
    release(OLD);
    makeLive(OLD);
  });

  it("changes nothing on the server when the build fails", () => {
    const { status } = deploy(undefined, { env: { FAIL_BUILD: "1" } });
    expect(status).toBe(1);
    expect(releases()).toEqual([OLD]);
    expect(live()).toBe(OLD);
    expect(readdirSync(join(root, "tmp"))).toEqual([]);
  });

  it("removes the new release when the upload breaks off", () => {
    write(join(root, "bin", "rsync"), '#!/usr/bin/env bash\nto="${!#}"; echo half > "${to#*:}/server.js"; exit 23\n', 0o755);
    const { status, out } = deploy();
    expect(status).toBe(23);
    expect(out).toContain("failed before the release went live; removing");
    expect(releases()).toEqual([OLD]);
    expect(live()).toBe(OLD);
  });

  it.each([
    ["FAIL_LOCAL", "the app does not answer on 127.0.0.1:3000"],
    ["FAIL_PM2", "is already current"],
  ])("keeps a release that is already current, without marking it as good (%s)", (failure, message) => {
    const { status, out } = deploy(undefined, { env: { [failure]: "1" } });
    expect(status).toBe(1);
    expect(out).toContain(message);
    expect(out).toContain("run scripts/rollback-web.sh");
    expect(live()).not.toBe(OLD);
    expect(existsSync(join(web, "current", ".activated"))).toBe(false);
    // And the way back works.
    expect(rollback(["TARGET=staging", "--yes"]).status).toBe(0);
    expect(live()).toBe(OLD);
  });

  it("fails when the site does not reach the API through /backend", () => {
    const { status, out } = deploy(undefined, { env: { HEALTH_BODY: "<html>", HEALTH_CODE: "502" } });
    expect(status).toBe(1);
    expect(out).toContain("answered 502 without the API's health body");
    expect(out).toContain("TARGET=staging scripts/rollback-web.sh");
    expect(existsSync(join(web, "current", ".activated"))).toBe(false);
  });

  it("fails when the site does not answer from outside, although the app answers on the server", () => {
    const { status, out } = deploy(undefined, { env: { FAIL_SITE: "1" } });
    expect(status).toBe(1);
    expect(out).toContain("is live but failed its check");
    expect(live()).not.toBe(OLD);
    expect(existsSync(join(web, "current", ".activated"))).toBe(false);
  });

  it("fails when PM2 keeps running a release from another folder", () => {
    const elsewhere = join(root, "old-web");
    cpSync(join(web, "releases", OLD), join(elsewhere, "current"), { recursive: true });
    write(join(pm2, "cwd"), join(elsewhere, "current"));
    const { status, out } = deploy();
    expect(status).toBe(1);
    expect(out).toMatch(/127\.0\.0\.1:3000 answers, but not with \d{14}-/);
    expect(out).toContain(`another 'exec cwd' than ${web}/current`);
    expect(existsSync(join(web, "current", ".activated"))).toBe(false);
  });

  it.each([
    ["FAIL_LOCAL", { FAIL_LOCAL: "1" }],
    ["FAIL_SITE", { FAIL_SITE: "1" }],
    ["the API's health", { HEALTH_BODY: "<html>", HEALTH_CODE: "502" }],
  ])("never marks a release that failed its checks, whatever is deployed after it (%s)", (_name, env: Record<string, string>) => {
    expect(deploy(undefined, { env }).status).toBe(1);
    const broken = live();
    git("commit", "-q", "--allow-empty", "-m", "a fix that does not help");
    expect(deploy(undefined, { env }).status).toBe(1);
    expect(existsSync(join(web, "releases", broken, ".activated"))).toBe(false);
    expect(rollback(["TARGET=staging", "--yes"]).out).toContain(`live on staging: ${OLD} (aaaaaaa)`);

    git("commit", "-q", "--allow-empty", "-m", "the fix");
    expect(deploy().status).toBe(0);
    expect(existsSync(join(web, "releases", broken, ".activated"))).toBe(false);
    expect(rollback(["TARGET=staging", "--yes"]).out).toContain(`live on staging: ${OLD} (aaaaaaa)`);
  });

  it("does not mark it on a new server either, where no release was ever good", () => {
    rmSync(join(web, "current"));
    rmSync(join(web, "releases", OLD), { recursive: true });
    expect(deploy(undefined, { env: { FAIL_SITE: "1" } }).status).toBe(1);
    const broken = live();
    git("commit", "-q", "--allow-empty", "-m", "the fix");
    expect(deploy().status).toBe(0);
    expect(existsSync(join(web, "releases", broken, ".activated"))).toBe(false);
    expect(rollback(["TARGET=staging", "--yes"]).out).toContain("no activated release is older than");
  });

  it("only warns when the API answers but reports a degraded dependency", () => {
    const { status, out } = deploy(undefined, { env: { HEALTH_CODE: "503" } });
    expect(status).toBe(0);
    expect(out).toContain("warning: the API reports a degraded dependency");
  });
});

describe("deploy-web.sh: old releases", () => {
  it("keeps the newest five that were live and the newest five of any kind, whatever is current", () => {
    const good = Array.from({ length: 7 }, (_, i) => release(`2026120${i + 1}000000-aaaaaaa`));
    const bad = Array.from({ length: 4 }, (_, i) => release(`2026121${i}000000-bbbbbbb`, null));
    makeLive(good[0]!);
    expect(deploy().status).toBe(0);
    expect(releases()).toEqual([...good.slice(3), ...bad, live()]);
  });

  it("marks the live release of the old script, so there is something to go back to", () => {
    const old = release("20261201000000-aaaaaaa", null);
    const older = release("20261130000000-ccccccc", null);
    makeLive(old);
    expect(deploy().status).toBe(0);
    expect(readFileSync(join(web, "releases", old, ".activated"), "utf8")).toMatch(/^aaaaaaa \d{4}-/);
    expect(existsSync(join(web, "releases", older, ".activated"))).toBe(false);
    expect(rollback(["TARGET=staging", "--yes"]).out).toContain(`live on staging: ${old} (aaaaaaa)`);
  });
});

describe("deploy-web.sh: production", () => {
  const production = (input: string, args: string[] = [], env: Record<string, string> = {}) => deploy(["TARGET=production", ...args], { input, env });

  it("deploys the tag once it was typed", () => {
    tagRelease();
    const { status, out, calls } = production("v1.0.0\n");
    expect(out).toContain("Deploy v1.0.0 to PRODUCTION? Type the tag:");
    expect(status).toBe(0);
    expect(readFileSync(join(web, "current", "REVISION"), "utf8").trim()).toBe("v1.0.0");
    expect(readFileSync(join(web, "current", ".activated"), "utf8")).toMatch(/^v1\.0\.0 2\d{3}-/);
    expect(calls).toContain("pnpm build env=production release=v1.0.0");
    expect(calls).toContain("ssh deployer@production.example.test");
    expect(calls).not.toContain("staging");
  });

  it.each(["", "y\n", "v1.0\n", "V1.0.0\n", "v1.0.1\n"])("does nothing when %j is typed", (input) => {
    tagRelease();
    const { status, out, calls } = production(input);
    expect(status).toBe(1);
    expect(out).toContain("Nothing was deployed");
    expect(calls).not.toContain("pnpm");
    expect(releases()).toEqual([]);
  });

  it.each<[string, () => void, string]>([
    ["no tag", () => undefined, "has no annotated tag vX.Y.Z"],
    ["a lightweight tag", () => void git("tag", "v1.0.0"), "has no annotated tag vX.Y.Z"],
    ["a tag of another form", () => void git("tag", "-a", "v1.0.0-rc1", "-m", "rc"), "has no annotated tag vX.Y.Z"],
    ["a tag on an older commit", () => (tagRelease(), void git("commit", "-q", "--allow-empty", "-m", "two")), "has no annotated tag vX.Y.Z"],
    ["a tag that was not pushed", () => void git("tag", "-a", "v1.0.0", "-m", "one"), "tag v1.0.0 is not on origin"],
    ["another tag of that name on origin", () => (tagRelease(), git("tag", "-d", "v1.0.0"), void git("tag", "-a", "v1.0.0", "-m", "moved")), "tag v1.0.0 on origin is another one"],
    ["a changed file", () => (tagRelease(), write(join(repo, "public", "mark.svg"), "x")), "the working tree is not clean"],
    ["a file git does not know", () => (tagRelease(), write(join(repo, "extra.txt"), "x")), "the working tree is not clean"],
    ["no origin to ask", () => (tagRelease(), git("remote", "set-url", "origin", join(root, "gone.git"))), "could not ask origin"],
  ])("refuses %s", (_name, prepare, message) => {
    prepare();
    const { status, out, calls } = production("v1.0.0\n");
    expect(status).toBe(1);
    expect(out).toContain(message);
    expect(calls).toBe("");
  });

  it("takes the highest version when a commit has two tags", () => {
    tagRelease("v1.9.0");
    tagRelease("v1.10.0");
    expect(production("v1.10.0\n").status).toBe(0);
  });

  it("deploys HEAD only, checks CI like staging, and needs CSP_IMG_ORIGINS", () => {
    tagRelease();
    const first = git("rev-parse", "HEAD");
    expect(production("v1.0.0\n", [], { GH_STATE: "failure" }).out).toContain("is 'failure', not 'success'");
    write(join(web, "shared", ".env.production"), "API_INTERNAL_URL=http://127.0.0.1:8081\n");
    expect(production("v1.0.0\n").out).toContain("error: CSP_IMG_ORIGINS is not set");
    write(join(web, "shared", ".env.production"), "API_INTERNAL_URL=http://127.0.0.1:8081\nCSP_IMG_ORIGINS=api.example.test\n");
    expect(production("v1.0.0\n").out).toContain("error: CSP_IMG_ORIGINS has entries that are not an http(s) origin (api.example.test)");
    git("commit", "-q", "--allow-empty", "-m", "two");
    expect(production("v1.0.0\n", [first]).out).toContain("production deploys HEAD only");
    expect(releases()).toEqual([]);
  });
});

describe("rollback-web.sh", () => {
  const [A, B, BAD, C, D] = ["20261201000000-aaaaaaa", "20261202000000-bbbbbbb", "20261203000000-eeeeeee", "20261204000000-ccccccc", "20261205000000-ddddddd"] as const;
  beforeEach(() => {
    release(A, "v1.0.0 2026-12-01T00:00:00Z ci=success");
    release(B, "v1.0.1 2026-12-02T00:00:00Z ci=success");
    release(BAD, null);
    release(C, "v1.1.0 2026-12-04T00:00:00Z ci=success");
    release(D, "v1.2.0 2026-12-05T00:00:00Z ci=success");
    makeLive(C);
  });

  it("goes to the newest activated release older than the live one, after printing its version", () => {
    const { status, out, calls } = rollback(["TARGET=production"], { input: "v1.0.1\n" });
    expect(status).toBe(0);
    expect(out).toContain(`from ${C} back to ${B}, version v1.0.1, first live 2026-12-02T00:00:00Z`);
    expect(out.indexOf("version v1.0.1")).toBeLessThan(out.indexOf("Type the version:"));
    expect(out).toContain(`live on production: ${B} (v1.0.1)`);
    expect(live()).toBe(B);
    expect(calls).toContain(`pm2 reload ecosystem.config.cjs --update-env in ${B}`);
    expect(calls).toContain("sudo /usr/local/sbin/tarteeba-activate web");
    expect(calls).toContain("curl https://web.production.example.test/backend/api/v1/public/health");
    expect(releases()).toEqual([A, B, BAD, C, D]);
  });

  it("goes back one further the second time, then says there is nothing left", () => {
    expect(rollback(["TARGET=staging", "--yes"]).status).toBe(0);
    expect(rollback(["TARGET=staging", "RELEASE=previous", "--yes"]).status).toBe(0);
    expect(live()).toBe(A);
    const { status, out } = rollback(["TARGET=staging", "--yes"]);
    expect(status).toBe(1);
    expect(out).toContain(`no activated release is older than ${A}`);
    expect(live()).toBe(A);
  });

  it("takes the release it is told, also a newer one", () => {
    expect(rollback(["TARGET=staging", `RELEASE=${D}`, "--yes"]).status).toBe(0);
    expect(live()).toBe(D);
  });

  it.each([
    [BAD, "is not an activated release"],
    ["20260101000000-fffffff", "is not an activated release"],
    [C, "is already live"],
    ["../shared", "is not a release directory name"],
    ["x;reboot", "is not a release directory name"],
  ])("refuses RELEASE=%s", (name, message) => {
    const { status, out, calls } = rollback(["TARGET=staging", `RELEASE=${name}`, "--yes"]);
    expect(status).toBe(1);
    expect(out).toContain(message);
    expect(live()).toBe(C);
    expect(calls).not.toContain("pm2");
  });

  it.each([
    ["TARGET=production", "", "is not v1.0.1. Nothing was changed"],
    ["TARGET=production", "yes\n", "is not v1.0.1. Nothing was changed"],
    ["TARGET=staging", "no\n", "Nothing was changed"],
  ])("changes nothing on %s when %j is typed", (target, input, message) => {
    const { status, out, calls } = rollback([target], { input });
    expect(status).toBe(1);
    expect(out).toContain(message);
    expect(live()).toBe(C);
    expect(calls).not.toContain("pm2");
  });

  it("does not let --yes answer for production", () => {
    expect(rollback(["TARGET=production", "--yes"]).status).toBe(1);
    expect(live()).toBe(C);
  });

  it("fails loudly when the older release does not answer either", () => {
    const { status, out } = rollback(["TARGET=staging", "--yes"], { env: { FAIL_LOCAL: "1" } });
    expect(status).toBe(1);
    expect(out).toContain(`${B} is current but does not answer`);
  });

  it("needs a target and a server it can reach", () => {
    expect(rollback([]).out).toContain("TARGET is not set");
    expect(rollback(["TARGET=staging", "--now"]).out).toContain("unknown argument: --now");
    expect(rollback(["TARGET=staging", "--yes"], { env: { FAIL_SSH: "1" } }).out).toContain("could not read the releases on staging.example.test");
    expect(live()).toBe(C);
  });
});
