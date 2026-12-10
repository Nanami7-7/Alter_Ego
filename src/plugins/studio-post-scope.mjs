// Set only for a verified partial build started by the local management console.
export function studioExcludedPosts() {
 const value=process.env.ALTER_EGO_STUDIO_EXCLUDE_POSTS;
 if(!value)return [];
 const files=JSON.parse(value);
 if(!Array.isArray(files)||files.some(file=>typeof file!=="string"||!file.endsWith(".md")&&!file.endsWith(".mdx")||/[!*?{}[\]\\()]/.test(file)||file.split("/").some(part=>!part||part==="."||part==="..")))throw new Error("Invalid Studio post exclusions");
 return files;
}
