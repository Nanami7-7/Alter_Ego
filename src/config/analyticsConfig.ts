import type { AnalyticsConfig } from "../types/analyticsConfig";

export const analyticsConfig: AnalyticsConfig = {
	// Add your own analytics IDs and URLs here when you deploy the site.
	googleAnalyticsId: "",
	microsoftClarityId: "",
	umamiAnalytics: {
		websiteId: "d7c6a7f9-93b0-406e-805a-dec0fc0222f0",
		scriptUrl: "https://cloud.umami.is/script.js",
		hostUrl: "",
		shareId: "qzd7o0acxjQHodkh",
		shareApiBase: "https://cloud.umami.is/analytics/us",
		historicalStats: {
			visitors: 0,
			pageviews: 0,
		},
		showPageViews: true,
		showSiteStats: true,
		replaysScriptUrl: "",
		trackOutboundLinks: false,
		collectWebVitals: false,
		replays: {
			enabled: false,
			sampleRate: 0,
			maskLevel: "strict",
			maxDuration: 0,
			blockSelector: "",
		},
	},
	la51Analytics: {
		Id: "",
		sdkUrl: "",
		ck: "",
		autoTrack: false,
		hashMode: false,
		screenRecord: false,
	},
};
const umami = analyticsConfig.umamiAnalytics;
export const showUmamiSiteStats: boolean = Boolean(
	umami?.websiteId && umami.shareId && umami.shareApiBase && umami.showSiteStats !== false,
);
