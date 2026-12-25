import type { AllowedValue } from "./types";

export function enumValueMeaning(value: AllowedValue): string {
	return typeof value === "string" ? "" : value.label?.trim() || value.name?.trim() || value.meaning?.trim() || "";
}

export function enumValueCode(value: AllowedValue): string {
	return typeof value === "string" ? value : value.code;
}

export function enumValueDeprecated(value: AllowedValue): boolean {
	return typeof value !== "string" && value.deprecated === true;
}

export function enumValueReplacedBy(value: AllowedValue): string {
	return typeof value === "string" ? "" : value.replacedBy ?? "";
}

export function enumValueText(value: AllowedValue): string {
	const meaning = enumValueMeaning(value);
	const code = enumValueCode(value);
	const text = meaning && meaning !== code ? `${meaning}（${code}）` : code;
	return `${text}${typeof value !== "string" && value.deprecated ? "（已废弃）" : ""}`;
}

export function setEnumValueMeaning(value: AllowedValue, meaning: string) {
	if (typeof value === "string") return;
	if (value.label !== undefined) value.label = meaning;
	if (value.meaning !== undefined || value.label === undefined) value.meaning = meaning;
}
