// The 1.1.0 runtime and declarations use Expressive Code only, not Starlight.
// Keep the badge plugin while avoiding its unused Astro 5 documentation stack.
module.exports = {
 hooks: {
  readPackage(pkg) {
   if (pkg.name === "expressive-code-language-badge" && pkg.version === "1.1.0") {
    delete pkg.peerDependencies?.["@astrojs/starlight"];
   }
   return pkg;
  },
 },
};
