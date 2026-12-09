import anya from "@/assets/home-intro/openers/anya.mp4?url";
import anyaCharacter from "@/assets/home-intro/openers/anya-character.mp4?url";
import anyaCharacterPoster from "@/assets/home-intro/openers/anya-character.webp?url";
import anyaPoster from "@/assets/home-intro/openers/anya.webp?url";
import kanna from "@/assets/home-intro/openers/kanna.mp4?url";
import kannaPoster from "@/assets/home-intro/openers/kanna.webp?url";
import subaru from "@/assets/home-intro/openers/subaru.mp4?url";
import subaruPoster from "@/assets/home-intro/openers/subaru.webp?url";
import paimon from "@/assets/home-intro/openers/paimon.mp4?url";
import paimonPoster from "@/assets/home-intro/openers/paimon.webp?url";
import paimonMobile from "@/assets/home-intro/openers/paimon-mobile.mp4?url";
import paimonMobilePoster from "@/assets/home-intro/openers/paimon-mobile.webp?url";

// Times refer to the compressed clips. Kanna already starts at source 00:03;
// Subaru is cut before the expression change. Coordinates use a 1280×720 frame.
export const openerPreferenceKey = "ae:intro-opener:v1";

type HomeAnimeOpener = {
	id: string;
	label: string;
	src: string;
	poster: string;
	pause: number | null;
	resume: boolean;
	x: number;
	y: number;
	size: number;
	composition?: "character" | "fixed-gate" | "anya-room";
	mobileSrc?: string;
	mobilePoster?: string;
	// Scale used by build-anime-openers.py to composite the 2048px gate.
	gateScale: number;
};

export const homeAnimeOpeners: HomeAnimeOpener[] = [
	{
		id: "anya",
		label: "阿尼亚",
		composition: "anya-room",
		src: anya,
		mobileSrc: anyaCharacter,
		mobilePoster: anyaCharacterPoster,
		poster: anyaPoster,
		// The last syllable of “suki” finishes around 3.35 seconds.
		pause: 3.4,
		resume: true,
		x: 650,
		y: 280,
		size: 190,
		gateScale: 0.4,
	},
	{
		id: "kanna",
		label: "康娜",
		composition: "character",
		src: kanna,
		poster: kannaPoster,
		pause: null,
		resume: false,
		x: 643,
		y: 412,
		size: 294,
		gateScale: 0.625,
	},
	{
		id: "subaru",
		label: "安和昴",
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
		label: "派蒙",
		composition: "fixed-gate",
		mobileSrc: paimonMobile,
		mobilePoster: paimonMobilePoster,
		src: paimon,
		poster: paimonPoster,
		pause: 8.76,
		resume: true,
		x: 643,
		y: 412,
		size: 294,
		gateScale: 0.625,
	},
];
