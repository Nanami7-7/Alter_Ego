// Share an in-flight request as well as its result for this document only.
// Calendar, recommendations and search must not hold on to a rejected request.
const records = new Map();
export function loadPostMeta(url) {
	if (!records.has(url)) {
		const request = fetch(url)
			.then((response) => {
				if (!response.ok) throw new Error(`Post index: ${response.status}`);
				return response.json();
			})
			.then((posts) => {
				if (!Array.isArray(posts)) throw new Error("Invalid post index");
				return posts;
			})
			.catch((error) => {
				records.delete(url);
				throw error;
			});
		records.set(url, request);
	}
	return records.get(url);
}
