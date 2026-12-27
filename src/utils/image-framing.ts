/** Fraction of the original visible when fitting an image with object-fit: cover. */
export function visibleFraction(imageRatio: number, frameRatio: number): number {
	if (!(imageRatio > 0 && frameRatio > 0)) return 0;
	return Math.min(imageRatio / frameRatio, frameRatio / imageRatio);
}

/** Prefer a crop below 25%; on unusual screens stay close to the best fit. */
export function rotationCandidates<T>(items: T[], frameRatio: number, ratio: (item: T) => number): T[] {
	const scores = items.map((item) => visibleFraction(ratio(item), frameRatio));
	const threshold = Math.min(0.75, Math.max(0, ...scores) - 0.08);
	return items.filter((_, i) => scores[i] >= threshold);
}
