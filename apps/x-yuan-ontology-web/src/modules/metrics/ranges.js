// Each formula input may pin some time or dimension fields. Join on the remaining keys.
// A publication date describes the evidence and does not distinguish business values.
export function parseFilter(names, condition) {
	if (!names.length) return { error: "此来源没有可区分的时间或维度，请选择其他来源" };
	const hint = names[0] + "=值，可用逗号分隔多个条件";
	const match = new Map();
	for (const part of (condition || "").trim().split(/[,，]/)) {
		const pos = part.indexOf("=");
		const name = part.slice(0, pos).trim(),
			value = part.slice(pos + 1).trim();
		const i = names.indexOf(name);
		if (pos < 1 || i < 0 || !value || match.has(i)) return { hint, error: "请按“字段=值”填写，可用字段有" + names.join("、") };
		match.set(i, value);
	}
	return { hint, match, key: JSON.stringify([...match].sort(([a], [b]) => a - b)) };
}

export function rowScope(metric, row, match = new Map()) {
	const columns = [...(metric.timeFields || []), ...metric.dims];
	const subset = columns.map((key, i) => [key, row.keys[i]]).filter(([key], i) => !match.has(i) && key !== "published");
	const label =
		subset
			.map(([, v]) => v)
			.filter(Boolean)
			.join(" · ") || "当前值";
	const key = subset.length ? JSON.stringify(subset.sort(([a], [b]) => a.localeCompare(b))) : "";
	return { key, label, row };
}

export function selectRows(metric, rows, range, match = new Map()) {
	return rows.flatMap(row => {
		for (const [i, value] of match) if (row.keys[i] !== value) return [];
		const item = rowScope(metric, row, match);
		return range && item.key && item.key !== range ? [] : [item];
	});
}
