import type { Catalog, DirectoryKind, EditorForm, Query, Term, Vocabulary, Domain } from "./types";

export const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase();
export const characterCount = (value: string) => [...value].length;
export const blankQuery = (): Query => ({ keyword: "", domainId: "", vocabularyId: "" });
export const blankForm = (): EditorForm => ({
	name: "",
	definition: "",
	aliasText: "",
	domainIds: [],
	vocabularyIds: [],
	code: "",
	description: ""
});
export function parseAliases(value: string, name: string): string[] {
	const seen = new Set([normalize(name)]);
	return value
		.split(/[,，;；\n]/)
		.map(v => v.trim())
		.filter(v => {
			const key = normalize(v);
			if (!v || seen.has(key)) return false;
			seen.add(key);
			return true;
		});
}
export function validateForm(kind: DirectoryKind, form: EditorForm, catalog: Catalog, id: string) {
	const errors: Record<string, string> = {};
	const text = (field: "name" | "definition" | "description", max: number, required = false) => {
		const value = form[field].trim();
		if (required && !value) errors[field] = "此项不能为空";
		else if (characterCount(value) > max) errors[field] = `最多允许${max}个字符`;
	};
	text("name", 200, true);
	if (kind === "terms") {
		text("definition", 10000, true);
		const rawAliases = form.aliasText
			.split(/[,，;；\n]/)
			.map(v => v.trim())
			.filter(Boolean);
		if (rawAliases.some(v => characterCount(v) > 200)) errors.aliases = "每个别名最多200个字符";
		else if (parseAliases(form.aliasText, form.name).length > 50) errors.aliases = "最多允许50个别名";
		if (!form.domainIds.length) errors.domainIds = "请至少选择一个领域";
		else if (form.domainIds.some(id => !catalog.domains.some(d => d.id === id)))
			errors.domainIds = "所选领域已不存在，请重新选择";
		if (form.vocabularyIds.some(id => !catalog.vocabularies.some(v => v.id === id)))
			errors.vocabularyIds = "所选词表已不存在，请重新选择";
	} else {
		text("description", 2000);
		if (catalog[kind].some(v => v.id !== id && normalize(v.name) === normalize(form.name))) errors.name = "名称已存在";
		if (kind === "domains") {
			if (!/^[A-Z][A-Z0-9_-]{1,31}$/.test(form.code.trim()))
				errors.code = "编码须为2–32位大写字母、数字、下划线或短横线，并以字母开头";
			else if (catalog.domains.some(d => d.id !== id && normalize(d.code) === normalize(form.code))) errors.code = "编码已存在";
		}
	}
	return errors;
}
export function payload(kind: DirectoryKind, form: EditorForm) {
	if (kind === "terms")
		return {
			name: form.name.trim(),
			definition: form.definition.trim(),
			aliases: parseAliases(form.aliasText, form.name),
			domainIds: [...new Set(form.domainIds)],
			vocabularyIds: [...new Set(form.vocabularyIds)]
		};
	return {
		name: form.name.trim(),
		description: form.description.trim(),
		...(kind === "domains" ? { code: form.code.trim() } : {})
	};
}
export function queryRows(catalog: Catalog, kind: DirectoryKind, query: Query): (Term | Vocabulary | Domain)[] {
	const q = normalize(query.keyword);
	return [...catalog[kind]]
		.filter(row => {
			if (kind === "terms") {
				const term = row as Term;
				return (
					(!q || [term.name, term.definition, ...term.aliases].some(v => normalize(v).includes(q))) &&
					(!query.domainId || term.domainIds.includes(query.domainId)) &&
					(!query.vocabularyId || term.vocabularyIds.includes(query.vocabularyId))
				);
			}
			const item = row as Vocabulary;
			return (
				!q || [item.name, item.description, kind === "domains" ? (row as Domain).code : ""].some(v => normalize(v).includes(q))
			);
		})
		.sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || a.id.localeCompare(b.id));
}
