import type { AllowedValue } from "./types";

export function enumValueMeaning(value: AllowedValue): string {
	return value.label?.trim() || value.meaning?.trim() || "";
}

export function enumValueText(value: AllowedValue): string {
	const meaning = enumValueMeaning(value);
	const text = meaning && meaning !== value.code ? `${meaning}（${value.code}）` : value.code;
	return `${text}${value.deprecated ? "（已废弃）" : ""}`;
}

export function setEnumValueMeaning(value: AllowedValue, meaning: string) {
	if (value.label !== undefined) value.label = meaning;
	if (value.meaning !== undefined || value.label === undefined) value.meaning = meaning;
}
