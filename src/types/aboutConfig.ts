export type AboutConfig = {
	role: string;
	description: string;
	status: string;
	interestsDescription: string;
	interests: string[];
	technologies: string[];
	technologyNote: string;
	projects: {
		name: string;
		description: string;
		url: string;
		icon: string;
		tags: string[];
	}[];
	contacts: {
		name: string;
		url: string;
		icon: string;
	}[];
	milestones: {
		date: string;
		title: string;
		description: string;
	}[];
	footerTitle: string;
};
