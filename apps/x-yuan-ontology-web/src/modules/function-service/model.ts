import type { FunctionDraft } from "./types";

export function normalizeDraft(value: Partial<FunctionDraft> = {}): FunctionDraft {
	return {
		name: "",
		definition: "",
		domainId: "",
		ownerId: "",
		source: "",
		changeReason: "",
		language: "JAVASCRIPT",
		sourceText: "",
		inputSchemaText: "",
		outputSchemaText: "",
		effect: "PURE",
		dependencies: [],
		capabilities: [],
		resourcePolicy: { timeoutSeconds: 10, memoryMiB: 256, tmpMiB: 16 },
		...JSON.parse(JSON.stringify(value))
	};
}
export function sampleSource(language: FunctionDraft["language"]) {
	return language === "PYTHON"
		? 'def main(input, context):\n    return {"total": sum(input["items"])}\n'
		: "export function main(input, context) {\n  return { total: input.items.reduce((sum, value) => sum + value, 0) };\n}\n";
}
export function sampleDraft(language: FunctionDraft["language"]): FunctionDraft {
	return normalizeDraft({
		name: "数值求和",
		definition: "对输入数值数组求和，返回计算结果",
		ownerId: "函数维护者",
		source: "手工编写",
		language,
		sourceText: sampleSource(language),
		inputSchemaText: JSON.stringify(
			{ type: "object", properties: { items: { type: "array", items: { type: "number" }, minItems: 1 } }, required: ["items"] },
			null,
			2
		),
		outputSchemaText: JSON.stringify({ type: "object", properties: { total: { type: "number" } }, required: ["total"] }, null, 2)
	});
}
export function parseArray(text: string, name: string): unknown[] {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new Error(`${name}必须为合法JSON数组`);
	}
	if (!Array.isArray(value)) throw new Error(`${name}必须为JSON数组`);
	return value;
}
export function parseJson(text: string, name: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		throw new Error(`${name}必须为合法JSON，null与字段缺失含义不同`);
	}
}

/** Presentation only: tokens never validate, transform, or execute source. Vue escapes their text. */
export function sourceTokens(source: string) {
	const pattern =
		/\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:export|function|return|const|let|if|else|throw|new|async|await|def|import|from|raise|True|False|None|true|false|null)\b|\b\d+(?:\.\d+)?\b/g;
	const tokens: { text: string; kind: string }[] = [];
	let offset = 0;
	for (const match of source.matchAll(pattern)) {
		const index = match.index ?? 0;
		if (index > offset) tokens.push({ text: source.slice(offset, index), kind: "plain" });
		const text = match[0];
		tokens.push({
			text,
			kind: /^(\/\/|\/\*|#)/.test(text) ? "comment" : /^["']/.test(text) ? "string" : /^\d/.test(text) ? "number" : "keyword"
		});
		offset = index + text.length;
	}
	if (offset < source.length) tokens.push({ text: source.slice(offset), kind: "plain" });
	return tokens;
}
