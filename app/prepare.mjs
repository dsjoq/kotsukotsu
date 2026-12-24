// Collects the pages for the app: the extension's files, with the app's own platform.js.
import { cpSync, rmSync } from "node:fs";

const path = (p) => new URL(p, import.meta.url);
const EXTENSION_ONLY = /[/\\](manifest\.json|background\.js)$/;

rmSync(path("ui"), { recursive: true, force: true });
cpSync(path("../extension"), path("ui"), { recursive: true, filter: (file) => !EXTENSION_ONLY.test(file) });
cpSync(path("platform.js"), path("ui/platform.js"));
