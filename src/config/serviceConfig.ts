/** Optional service endpoints. Leave empty for a standalone static site. */
export const serviceConfig = {
	serverStatusUrl: "/api/server-status",
	friendVisibilityUrl: "",
	commentLabelsUrl: "",
	commentAdminUrl: "",
	visitorLocationUrl: "https://v2.xxapi.cn/api/ip",
	ownerWalineUserIds: [1] as number[],
	aiWalineUserIds: [] as number[],
};
