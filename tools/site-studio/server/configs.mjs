import ts from "typescript";
import fs from "node:fs/promises";
import path from "node:path";
import { ROOT, StudioError, readRevision, atomicSave } from "./core.mjs";

export const CONFIGS = {
	profile: {file:"profileConfig.ts",symbol:"profileConfig",paths:["avatar","name","bio","links"]},
	site: {file:"siteConfig.ts",symbol:"siteConfig",paths:["subtitle","site_url","themeColor.hue","themeColor.defaultMode","navbar","keywords"]},
	announcement:{file:"announcementConfig.ts",symbol:"announcementConfig",paths:["title","icon","links"]},
	music:{file:"musicConfig.ts",symbol:"musicPlayerConfig",paths:["showInNavbar","mode","volume","playMode","showLyrics","local.playlist"]},
	gallery:{file:"galleryConfig.ts",symbol:"galleryConfig",paths:["albums.0.cover","albums.0.name","albums.0.description","columnWidth"]},
	intro:{file:"homePortfolioIntro.ts",symbol:"homePortfolioIntroSettings",paths:["defaultEnabled"]},
	openers:{file:"homeAnimeOpenersConfig.ts",symbol:"homeAnimeOpeners",paths:["0.label","0.pause","0.resume","0.x","0.y","0.size","0.gateScale","1.label","1.pause","1.resume","1.x","1.y","1.size","1.gateScale","2.label","2.pause","2.resume","2.x","2.y","2.size","2.gateScale","3.label","3.pause","3.resume","3.x","3.y","3.size","3.gateScale"]},
};
function unwrap(node) { while (node && (ts.isAsExpression(node)||ts.isSatisfiesExpression(node)||ts.isParenthesizedExpression(node))) node=node.expression; return node; }
function literal(node) {
	node=unwrap(node);
	if (!node) throw Error("missing");
	if (ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
	if (ts.isNumericLiteral(node)) return Number(node.text);
	if (node.kind===ts.SyntaxKind.TrueKeyword) return true;
	if (node.kind===ts.SyntaxKind.FalseKeyword) return false;
	if (node.kind===ts.SyntaxKind.NullKeyword) return null;
	if (ts.isPrefixUnaryExpression(node)&&node.operator===ts.SyntaxKind.MinusToken) return -literal(node.operand);
	if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
	if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.map(p=>{ if(!ts.isPropertyAssignment(p)) throw Error("expression"); return [p.name.text,literal(p.initializer)]; }));
	throw Error("表达式需要在编辑器中修改");
}
export function parseConfig(text,symbol,paths) {
	const source=ts.createSourceFile("config.ts",text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
	let root;
	for(const stmt of source.statements) if(ts.isVariableStatement(stmt)) for(const decl of stmt.declarationList.declarations) if(decl.name.getText(source)===symbol) root=unwrap(decl.initializer);
	if(!root) throw new StudioError("找不到配置声明："+symbol);
	return paths.map(key=>{
		let node=root;
		for(const segment of key.split(".")) {
			node=unwrap(node);
			if(node&&ts.isArrayLiteralExpression(node)) node=node.elements[Number(segment)];
			else if(node&&ts.isObjectLiteralExpression(node)) node=node.properties.find(p=>p.name?.text===segment)?.initializer;
			else node=undefined;
		}
		try { return {key,value:literal(node),editable:true,start:node.getStart(source),end:node.end,line:source.getLineAndCharacterOfPosition(node.pos).line+1}; }
		catch { return {key,editable:false,line:node?source.getLineAndCharacterOfPosition(node.pos).line+1:1,reason:"包含导入、常量或动态表达式，请在编辑器中修改"}; }
	});
}
function hasComments(text) {
 const scanner=ts.createScanner(ts.ScriptTarget.Latest,false,ts.LanguageVariant.Standard,text);
 for(let kind=scanner.scan();kind!==ts.SyntaxKind.EndOfFileToken;kind=scanner.scan())
  if(kind===ts.SyntaxKind.SingleLineCommentTrivia||kind===ts.SyntaxKind.MultiLineCommentTrivia) return true;
 return false;
}
export function patchConfig(text,symbol,paths,changes) {
	const fields=parseConfig(text,symbol,paths);
	const edits=[];
	for(const [key,value] of Object.entries(changes)) {
		const field=fields.find(f=>f.key===key);
		if(!field?.editable) throw new StudioError("不允许编辑配置字段："+key);
		if(value===undefined||JSON.stringify(value).length>100000) throw new StudioError("配置值过大");
		if(!key.endsWith("pause")&&field.value!==null&&typeof value!==typeof field.value) throw new StudioError("配置字段类型不匹配："+key);
		if (Array.isArray(field.value)!==Array.isArray(value)) throw new StudioError("需要数组："+key);
		if(key==="volume"&&(!(value>=0)||value>1)) throw new StudioError("音量范围为 0～1");
		if(key==="mode"&&value!=="local") throw new StudioError("首版只管理本地音乐");
		if(key==="playMode"&&!["list","one","random"].includes(value)) throw new StudioError("无效的播放模式");
		if(key.endsWith("pause")&&value!==null&&(!Number.isFinite(value)||value<0)) throw new StudioError("暂停时间必须是非负秒数或 null");
		if (typeof value==="number"&&!Number.isFinite(value)) throw new StudioError("数值无效");
		// Keep comments nested inside a composite node rather than silently rewriting them.
		if(typeof value==="object"&&hasComments(text.slice(field.start,field.end))) throw new StudioError("该复合字段含注释，请通过编辑器修改以保留注释");
		edits.push({...field,value});
	}
	for(const edit of edits.sort((a,b)=>b.start-a.start)) text=text.slice(0,edit.start)+JSON.stringify(edit.value,null,"\t")+text.slice(edit.end);
	return text;
}
export async function getConfig(id,root=ROOT) {
	const config=CONFIGS[id]; if(!config) throw new StudioError("未知配置");
	const file=path.join(root,"src/config",config.file); const {text,revision}=await readRevision(file);
	return {id,file:"src/config/"+config.file,revision,fields:parseConfig(text,config.symbol,config.paths)};
}
export async function saveConfig(id,input,root=ROOT) {
	const config=CONFIGS[id]; if(!config) throw new StudioError("未知配置");
	const file=path.join(root,"src/config",config.file); const {text,revision}=await readRevision(file);
	if(revision!==input.revision) throw new StudioError("配置已被外部修改",409,{revision});
	const patched=patchConfig(text,config.symbol,config.paths,input.changes);
	return atomicSave(file,patched,revision);
}
