import { fileURLToPath } from "node:url";

export function siteBuildOutput() {
 const target=process.env.ALTER_EGO_STUDIO_BUILD_OUTPUT;
 if(!target)return "dist";
 if(!/^\.site-studio\/releases\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/build$/.test(target))throw new Error("Invalid Studio build output directory");
 return target;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const {execFileSync}=await import("node:child_process");
 const bin=fileURLToPath(new URL("./../node_modules/pagefind/lib/runner/bin.cjs",import.meta.url));
 execFileSync(process.execPath,[bin,"--site",siteBuildOutput()],{stdio:"inherit"});
 // Index the complete article, then split the public reading copy only.
 const { splitLongPosts } = await import("./split-long-posts.mjs");
 await splitLongPosts(siteBuildOutput());
}
