const path = require("node:path");
const serverRoot = path.dirname(require.resolve("@waline/vercel/package.json"));
const Application = require(require.resolve("thinkjs", { paths: [serverRoot] }));
const instance = new Application({
	ROOT_PATH: serverRoot,
	APP_PATH: path.join(serverRoot, "src"),
	RUNTIME_PATH: "/var/lib/nanami-waline/runtime",
	proxy: true,
	env: "production",
});
instance.run();
think.config("host", "127.0.0.1");
think.config("port", 8360);
think.config("workers", 1);
