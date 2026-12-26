// Swup may replay small bundled modules as inline scripts after each swap.
const registered = new Set<string>();
export function bindOnce(name: string, bind: () => void): void {
	if (registered.has(name)) return;
	bind();
	registered.add(name);
}
