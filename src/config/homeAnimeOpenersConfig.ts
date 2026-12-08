import anya from "@/assets/home-intro/openers/anya.mp4?url";
import anyaPoster from "@/assets/home-intro/openers/anya.webp?url";
import kanna from "@/assets/home-intro/openers/kanna.mp4?url";
import kannaPoster from "@/assets/home-intro/openers/kanna.webp?url";
import subaru from "@/assets/home-intro/openers/subaru.mp4?url";
import subaruPoster from "@/assets/home-intro/openers/subaru.webp?url";
import paimon from "@/assets/home-intro/openers/paimon.mp4?url";
import paimonPoster from "@/assets/home-intro/openers/paimon.webp?url";

// Times refer to the compressed clips. Kanna already starts at source 00:03;
// Subaru is cut before the expression change. Coordinates use a 1280×720 frame.
type HomeAnimeOpener = {
	id: string;
	src: string;
	poster: string;
	pause: number | null;
	resume: boolean;
	x: number;
	y: number;
	size: number;
	composition?: "character";
	// Scale used by build-anime-openers.py to composite the 2048px gate.
	gateScale: number;
};

export const homeAnimeOpeners: HomeAnimeOpener[] = [
	{
		id: "anya",
		src: anya,
		poster: anyaPoster,
		pause: 3,
		resume: true,
		x: 650,
		y: 280,
		size: 190,
		gateScale: 0.4,
	},
	{
		id: "kanna",
		src: kanna,
		poster: kannaPoster,
		pause: null,
		resume: false,
		x: 550,
		y: 310,
		size: 258,
		gateScale: 0.55,
	},
	{
		id: "subaru",
		composition: "character",
		src: subaru,
		poster: subaruPoster,
		pause: null,
		resume: false,
		x: 780,
		y: 360,
		size: 294,
		gateScale: 0.625,
	},
	{
		id: "paimon",
		src: paimon,
		poster: paimonPoster,
		pause: 8.76,
		resume: true,
		x: 850,
		y: 300,
		size: 294,
		gateScale: 0.625,
	},
];
