// Formula grammar, static type checking and evaluation share the same function registry.
const functions = [
	["汇总统计", "SUM", "求和", "SUM(A)", 1, 26],
	["汇总统计", "AVG", "算术平均", "AVG(A)", 1, 26],
	["汇总统计", "MIN", "最小值", "MIN(A, B)", 1, 26],
	["汇总统计", "MAX", "最大值", "MAX(A, B)", 1, 26],
	["汇总统计", "COUNT", "有效值个数", "COUNT(A)", 1, 26],
	["汇总统计", "DISTINCTCOUNT", "去重计数", "DISTINCTCOUNT(A)", 1, 26],
	["汇总统计", "MEDIAN", "中位数", "MEDIAN(A)", 1, 26],
	["汇总统计", "WEIGHTEDAVG", "加权平均", "WEIGHTEDAVG(A, B)", 2, 2],
	["汇总统计", "STDDEV", "总体标准差", "STDDEV(A)", 1, 26],
	["条件判断", "IF", "条件分支", "IF(A >= B, 1, 0)", 3, 3],
	["条件判断", "COUNTIF", "按条件计数", 'COUNTIF(A, ">=90")', 2, 2],
	["条件判断", "SUMIF", "条件求和", 'SUMIF(A, ">0", B)', 2, 3],
	["条件判断", "AND", "全部满足", "AND(A > 0, B > 0)", 2, 26],
	["条件判断", "OR", "任一满足", "OR(A > 0, B > 0)", 2, 26],
	["条件判断", "NOT", "条件取反", "NOT(A = 0)", 1, 1],
	["条件判断", "DISTINCTCOUNTIF", "按条件去重计数", 'DISTINCTCOUNTIF(A, B, "条件值")', 3, 3],
	["日期与文本", "DAYS", "相差天数", "DAYS(A, B)", 2, 2],
	["日期与文本", "HOURS", "相差小时数", "HOURS(A, B)", 2, 2],
	["日期与文本", "CONTAINS", "包含文本", 'CONTAINS(A, "批次")', 2, 2],
	["数学运算", "ROUND", "四舍五入", "ROUND(A, 2)", 1, 2],
	["数学运算", "ABS", "绝对值", "ABS(A)", 1, 1],
	["数学运算", "SQRT", "平方根", "SQRT(A)", 1, 1],
	["数学运算", "POWER", "乘方", "POWER(A, 2)", 2, 2],
	["数学运算", "CEIL", "向上取整", "CEIL(A)", 1, 1],
	["数学运算", "FLOOR", "向下取整", "FLOOR(A)", 1, 1],
	["数学运算", "MOD", "取余", "MOD(A, B)", 2, 2],
	["数学运算", "LN", "自然对数", "LN(A)", 1, 1],
	["数学运算", "LOG", "指定底数的对数", "LOG(A, 10)", 1, 2],
	["缺值与异常", "DIVIDE", "安全除法，除零留空", "DIVIDE(A, B)", 2, 3],
	["缺值与异常", "ISBLANK", "判断是否为空", "ISBLANK(A)", 1, 1],
	["缺值与异常", "COALESCE", "取首个非空值", "COALESCE(A, B)", 2, 26],
	["缺值与异常", "BLANK", "返回空值", "BLANK()", 0, 0],
	["缺值与异常", "IFERROR", "运算出错时取备用值", "IFERROR(A / B, BLANK())", 2, 2]
];
const byFn = new Map(functions.map(x => [x[1], x]));
const templates = [
	["占比", "DIVIDE(A, B) * 100", "分母为零时留空"],
	["差额", "A - B", "比较两个值"],
	["增长率", "DIVIDE(A - B, B) * 100", "B 为基期值"],
	["汇总占比", "DIVIDE(SUM(A), SUM(B)) * 100", "先汇总分子、分母"],
	["加权平均", "WEIGHTEDAVG(A, B)", "A 为数值，B 为对应权重"],
	["达标率", 'DIVIDE(COUNTIF(A, ">=90"), COUNT(A)) * 100', "明细中达到 90 的占比"],
	["条件判断", "IF(A >= B, 1, 0)", "达到阈值 B 时取 1"],
	["变化幅度", "ABS(A - B)", "两值之差的绝对值"],
	["限定范围", "MAX(0, MIN(A, B))", "限制在 0 和上限 B 之间"],
	["布尔值占比", "DIVIDE(COUNTIF(A, TRUE), COUNT(A)) * 100", "统计“是”占有效记录的比例", [["布尔值", true]]],
	[
		"条件去重",
		'DISTINCTCOUNTIF(A, B, "条件值")',
		"筛选符合条件的记录，按实例标识去重",
		[
			["实例引用", true],
			["枚举", true]
		]
	],
	[
		"平均周期",
		"AVG(DAYS(A, B))",
		"逐行计算相差天数，再求平均",
		[
			["日期和时间", true],
			["日期和时间", true]
		]
	],
	[
		"运行时长",
		"HOURS(A, B)",
		"两个含时区时刻相差的小时数",
		[
			["日期和时间", false],
			["日期和时间", false]
		]
	],
	["批号计数", "DISTINCTCOUNT(A)", "文本去重，保留前导零", [["文本", true]]]
];
const withFormat = (p, formats) => (p.type === "日期和时间" && !p.grain ? { ...p, grain: formats?.[p.key] || "day" } : p);
export { functions, byFn, templates, withFormat };
export function createEvaluator({ domains, optionsFor, descriptionOf, numeric, textValue }) {
	const uniq = values => [...new Set(values)];
	const fail = s => {
		throw new Error(s);
	};
	const isNum = x => typeof x === "number" && Number.isFinite(x);
	const scal = x => (Array.isArray(x) ? fail("明细需先汇总，例如 SUM(A)") : x);
	const num = x => (isNum(scal(x)) ? x : fail("此处需要数值"));
	const truth = x => (typeof scal(x) === "boolean" ? x : fail("条件需要比较表达式，如 A > 0"));
	function compare(op, x, y) {
		if (x == null || y == null) return null;
		if (typeof scal(x) !== typeof scal(y)) fail("比较时两侧的类型应相同");
		switch (op) {
			case "=":
			case "==":
				return x === y;
			case "!=":
			case "<>":
				return x !== y;
			case ">":
				return x > y;
			case "<":
				return x < y;
			case ">=":
				return x >= y;
			case "<=":
				return x <= y;
		}
	}
	function parseRule(m) {
		const source = m.formula
			.trim()
			.replace(/[“”]/g, '"')
			.replace(
				/"[^"]*"|'[^']*'|[×÷−≥≤≠，（）]/g,
				c => ({ "×": "*", "÷": "/", "−": "-", "≥": ">=", "≤": "<=", "≠": "!=", "，": ",", "（": "(", "）": ")" })[c] || c
			);
		if (!source) fail("请输入计算公式");
		const ts =
			source.match(/"[^"]*"|'[^']*'|[0-9]+(?:\.[0-9]*)?(?:[Ee][+-]?[0-9]+)?|\.[0-9]+|[a-z_]+[a-z_0-9]*|>=|<=|<>|!=|==|\S/gi) ||
			[];
		if (ts.length > 260) fail("公式过长，请拆分成多个指标");
		const used = new Set(),
			kinds = new Set(),
			fns = new Set();
		let pos = 0;
		const eat = t => (ts[pos] === t ? (pos++, true) : false);
		const opRank = {
			"=": 1,
			"==": 1,
			"!=": 1,
			"<>": 1,
			">": 1,
			">=": 1,
			"<": 1,
			"<=": 1,
			"+": 2,
			"-": 2,
			"*": 3,
			"/": 3,
			"^": 5
		};
		function read(min = 1) {
			let node;
			if (eat("(")) {
				node = read();
				if (!eat(")")) fail("缺少右括号 )");
			} else if (eat("-")) node = { op: "neg", args: [read(4)] };
			else if (eat("+")) node = read(4);
			else {
				const t = ts[pos++];
				if (!t) fail("缺少元素或数值");
				const k = t.toUpperCase();
				if (/^["']/.test(t) && t.length > 1) node = { literal: t.slice(1, -1) };
				else if (Number.isFinite(Number(t))) node = { literal: Number(t) };
				else if (/^[A-Z]$/.test(k)) {
					const p = m.els.find(x => x.key === k);
					if (!p) fail("未定义元素 " + k);
					used.add(k);
					node = { key: k, multi: !!p.many };
				} else if (k === "TRUE" || k === "FALSE") node = { literal: k === "TRUE" };
				else {
					const fn = k === "AVERAGE" ? "AVG" : k,
						spec = byFn.get(fn);
					if (!spec) fail("无法识别「" + t + "」");
					if (!eat("(")) fail(fn + " 后需要括号");
					const args = [];
					if (!eat(")")) {
						do {
							args.push(read());
						} while (eat(","));
						if (!eat(")")) fail(fn + " 缺少逗号或右括号");
					}
					if (args.length < spec[4] || args.length > spec[5]) fail(fn + " 参数数量有误，例如 " + spec[3]);
					fns.add(fn);
					node = { fn, args };
				}
			}
			while (Object.hasOwn(opRank, ts[pos]) && opRank[ts[pos]] >= min) {
				const op = ts[pos++];
				node = { op, args: [node, read(opRank[op] + (op === "^" ? 0 : 1))] };
			}
			return node;
		}
		const tree = read();
		if (pos < ts.length) fail("请检查「" + ts[pos] + "」前的运算符或括号");
		if (!used.size) fail("请引用至少一个输入元素");

		const missing = m.els.filter(p => !used.has(p.key));
		if (missing.length) fail("公式尚未使用 " + missing.map(p => p.key).join("、"));
		const pairs = [],
			conditions = {},
			formats = {};
		const basic = type => ({ type, many: false, keys: [] }),
			N = basic("数值"),
			B = basic("布尔值");
		function normalizeType(p) {
			return { ...p, type: p.type === "整数" || !p.type ? "数值" : p.type, keys: p.key ? [p.key] : [] };
		}
		const kind = p => [p.type, p.target, p.grain, p.domain].join("|");
		function castEnum(v, domain, source) {
			if (source?.key && v.literals?.length) {
				const key = source.key;
				for (const item of v.literals) {
					(conditions[key] ??= new Set()).add(item.literal);
					const mapped = source.mapping?.find(x => x[0] === item.literal);
					if (mapped) item.literal = mapped[1];
				}
			}
			if (!domain) {
				if (v.type === "枚举") return;
				if (v.type !== "文本" || !v.literals?.length) fail("枚举需要与枚举项比较");
				v.type = "枚举";
				return;
			}
			const d = domains[domain];
			if (!d) fail("请选择枚举值域");
			if (v.type === "枚举" && v.domain === domain) return;
			if (v.type !== "文本" || !v.literals?.length) fail("请使用“" + d.name + "”中的枚举项");
			for (const x of v.literals) {
				const item = d.items.find(([code, name]) => code === x.literal || name === x.literal);
				if (!item) fail("“" + x.literal + "”不属于" + d.name + "，可选 " + d.items.map(i => i[1]).join("、"));
				x.literal = item[0];
			}
			v.type = "枚举";
			v.domain = domain;
		}
		function infer(n) {
			if (n.key) return normalizeType(m.els.find(x => x.key === n.key));
			if (!n.args)
				return typeof n.literal === "boolean" ? B : typeof n.literal === "number" ? N : { ...basic("文本"), literals: [n] };
			const k = n.fn || n.op,
				args = n.args.map(infer),
				[x, y, z] = args;
			const one = v => {
				if (v?.many) fail(k + " 需要单值，明细需先汇总");
			};
			const many = v => {
				if (!v?.many) fail(k + " 需要多条明细");
			};
			const has = (v, t) => {
				if (v.type !== t && v.type !== "空值") fail(k + " 需要" + t + "，当前为" + v.type);
			};
			const numericArg = v => {
				one(v);
				has(v, "数值");
			};
			const link = (...vs) => {
				const keys = uniq(vs.flatMap(v => v.keys));
				if (keys.length > 1) pairs.push(keys);
				return keys;
			};
			const agree = (l, r) => {
				if (l.type === "枚举") castEnum(r, l.domain, l);
				else if (r.type === "枚举") castEnum(l, r.domain, r);
				if (kind(l) !== kind(r))
					fail(k + " 两侧类型或取值范围不一致，当前为 " + [l, r].map(v => descriptionOf(v) || v.type).join("、"));
			};
			if (k === "BLANK") return basic("空值");
			if (["IF", "IFERROR", "COALESCE"].includes(k)) {
				if (k === "IF") {
					one(x);
					has(x, "布尔值");
				}
				const rest = args.slice(k === "IF" ? 1 : 0).filter(v => v.type !== "空值");
				if (!rest.length) return basic("空值");
				const ref = rest.find(v => v.type === "枚举") || rest[0];
				rest.forEach(v => {
					one(v);
					agree(ref, v);
				});
				return { ...ref, literals: rest.every(v => v.literals) ? rest.flatMap(v => v.literals) : null };
			}
			if (["DAYS", "HOURS"].includes(k)) {
				const day = k === "DAYS";
				for (const v of args) {
					has(v, "日期和时间");
					if (v.key) {
						const grain = day ? "day" : "instant";
						if (formats[v.key] && formats[v.key] !== grain) fail(v.key + " 不能同时按日期和时刻计算");
						formats[v.key] = grain;
					}
					if (v.grain && v.grain !== (day ? "day" : "instant"))
						fail(k + " 仅适用于" + (day ? "日期，含时刻请使用 HOURS" : "含时区的时刻，按日请使用 DAYS"));
				}
				if (!!x.many !== !!y.many) fail("起止时间应同为单值或同为多条明细");
				return { ...N, many: !!x.many, keys: x.many ? link(x, y) : [] };
			}
			if (k === "WEIGHTEDAVG") {
				args.forEach(v => {
					many(v);
					has(v, "数值");
				});
				link(x, y);
				return N;
			}
			if (["COUNTIF", "SUMIF", "DISTINCTCOUNTIF"].includes(k)) {
				const col = k === "DISTINCTCOUNTIF" ? y : x,
					cond = k === "DISTINCTCOUNTIF" ? z : y;
				many(col);
				one(cond);
				if (col.type === "数值" && cond.type === "文本" && cond.literals?.length === 1) {
					predicate(cond.literals[0].literal);
					n.numericTest = true;
				} else agree(col, cond);
				if (k === "SUMIF") {
					many(z || x);
					has(z || x, "数值");
					if (z) link(x, z);
				}
				if (k === "DISTINCTCOUNTIF") {
					many(x);
					link(x, y);
				}
				return N;
			}
			if (k === "COUNT") return N;
			if (k === "DISTINCTCOUNT") {
				for (const v of args.slice(1)) agree(x, v);
				return N;
			}
			if (k === "ISBLANK") {
				one(x);
				return B;
			}
			if (k === "CONTAINS") {
				args.forEach(v => {
					one(v);
					has(v, "文本");
				});
				return B;
			}
			if (["AND", "OR", "NOT"].includes(k)) {
				args.forEach(v => {
					one(v);
					has(v, "布尔值");
				});
				return B;
			}
			if (byFn.get(k)?.[0] === "汇总统计") {
				args.forEach(v => has(v, "数值"));
				return N;
			}
			if (opRank[k] === 1) {
				one(x);
				one(y);
				agree(x, y);
				if (!["=", "==", "!=", "<>"].includes(k)) {
					if (x.type === "枚举" && !x.domain) n.unresolvedOrder = true;
					else if (x.type === "枚举" && domains[x.domain]?.ordered) n.order = domains[x.domain].items.map(i => i[0]);
					else if (!["数值", "日期和时间"].includes(x.type)) fail(x.type + " 只支持相等或不等比较");
				}
				return B;
			}
			args.forEach(numericArg);
			return N;
		}
		const output = infer(tree),
			expected = normalizeType(m);
		if (output.many) fail("输出应为单值，请先汇总明细");
		if (output.type !== "空值") {
			if (m.type === "枚举") castEnum(output, m.domain);
			if (output.type !== expected.type) fail("公式返回" + output.type + "，与指标的" + expected.type + "结果不符");
		}
		// 只核对能够直接比较的单位。复合量及换算留给明确的业务规则。
		function unitOf(n) {
			if (n.key) return m.els.find(p => p.key === n.key)?.unit?.trim() || "";
			if (!n.args) return "";
			const key = n.fn || n.op,
				units = n.args.map(unitOf);
			if (["ABS", "ROUND", "FLOOR", "CEIL", "neg", "WEIGHTEDAVG"].includes(key)) return units[0];
			if (key === "SUMIF") return units[2] ?? units[0];
			if (key === "DAYS") return "天";
			if (key === "HOURS") return "小时";
			if (key === "IF") units.shift();
			if (
				opRank[key] === 1 ||
				["+", "-", "MIN", "MAX", "AVG", "MEDIAN", "STDDEV", "SUM", "IF", "IFERROR", "COALESCE"].includes(key)
			) {
				const list = [...new Set(units.filter(Boolean))];
				if (list.length > 1) fail(key + " 的输入单位不一致（" + list.join("、") + "），请核对输入元素");
				return opRank[key] === 1 ? "" : list[0] || "";
			}
			return "";
		}
		const resultUnit = unitOf(tree);
		if (numeric(m) && resultUnit && m.unit?.trim() && resultUnit !== m.unit.trim())
			fail("公式结果单位为" + resultUnit + "，与指标单位" + m.unit + "不一致");
		return { tree, fns, pairs, conditions, formats };
	}
	function predicate(s) {
		const match = String(s)
			.trim()
			.match(/^(>=|<=|!=|<>|=|>|<)?\s*([+-]?(?:\d+\.?\d*|\.\d+))$/);
		if (!match) fail('请输入数值条件，如 ">=90"');
		return x => x != null && compare(match[1] || "=", x, Number(match[2]));
	}
	function parseValue(v, p) {
		if (v == null || v === "") return null;
		const s = String(v).trim(),
			bad = msg => fail((p.key || "输入") + " · " + msg);
		if (p.type === "文本") return s ? String(v) : null;
		if (!s || s === "—") return null;
		if (p.type === "布尔值") {
			if (["true", "是"].includes(s.toLowerCase())) return true;
			if (["false", "否"].includes(s.toLowerCase())) return false;
			bad("请选择是或否");
		}
		if (p.type === "枚举" || p.type === "实例引用") {
			if ((p.type === "枚举" && !p.domain) || (p.type === "实例引用" && !p.target)) return s;
			const list = optionsFor(p);
			const option = list.find(([id, label]) => id === s || (p.type === "枚举" && s === label));
			if (!option) bad("请选用" + descriptionOf(p) + "中的有效" + (p.type === "枚举" ? "枚举项" : "实例标识"));
			return option[0];
		}
		if (p.type === "日期和时间") {
			const isDay = p.grain === "day";
			const m = s.match(
				/^(\d{4}-\d\d-\d\d)(?:T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)))?$/
			);
			if (!m || !!m[2] === isDay || !Number.isFinite(Date.parse(s)) || new Date(m[1]).toISOString().slice(0, 10) !== m[1])
				bad(isDay ? "需要有效的完整日期" : "需要含时区的日期和时间");
			return isDay ? Date.parse(s) / 86400000 : Date.parse(s);
		}
		if (!/^[+-]?(?:\d+\.?\d*|\.\d+)([Ee][+-]?\d+)?$/.test(s) || !Number.isFinite(Number(s))) bad("含无效的数值");
		if (p.type === "整数" && !Number.isSafeInteger(Number(s))) bad("需要安全范围内的整数");
		return Number(s);
	}
	function parseInput(v, p) {
		if (!p.many) return parseValue(v, p);
		const a = Array.isArray(v) ? v : v == null || v === "" ? [] : p.type === "文本" ? [v] : String(v).split(/[,，;；\n]/);
		return a.map((x, i) => {
			try {
				return parseValue(x, p);
			} catch (e) {
				fail("第 " + (i + 1) + " 行 " + e.message);
			}
		});
	}
	function evaluate(m, values = {}, validate = false) {
		const trace = [];
		try {
			const { tree, fns, pairs, conditions, formats } = parseRule(m);
			if (validate) return { fns, pairs, conditions, formats };
			m = { ...m, els: m.els.map(p => withFormat(p, formats)) };
			const parsed = new Map(m.els.map(p => [p.key, parseInput(values[p.key], p)]));
			const finite = x => (typeof x === "number" && !isNum(x) ? fail("无有效数值，请检查定义域或计算范围") : x);

			const pair = (a, b) => {
				if (a.length !== b.length) fail("两组明细条数不一致，请逐行对齐");
				return a.map((v, i) => [v, b[i]]);
			};
			const available = a => a.flat().filter(x => x != null);
			const total = a => a.reduce((x, y) => x + y, 0);
			function operation(n) {
				if (n.key) return parsed.get(n.key);
				if (!n.args) return n.literal;
				const k = n.fn || n.op,
					run = i => walk(n.args[i]);
				if (k === "IF") {
					const cond = run(0);
					return cond == null ? null : run(truth(cond) ? 1 : 2);
				}
				if (k === "IFERROR") {
					try {
						return run(0);
					} catch {
						return run(1);
					}
				}
				if (k === "COALESCE") {
					for (let i = 0; i < n.args.length; i++) {
						const v = run(i);
						if (v != null) return v;
					}
					return null;
				}
				if (k === "BLANK") return null;
				if (k === "ISBLANK") return run(0) == null;
				if (k === "AND" || k === "OR") {
					let blank = false;
					for (let i = 0; i < n.args.length; i++) {
						const v = run(i);
						if (v == null) {
							blank = true;
							continue;
						}
						if (truth(v) === (k === "OR")) return v;
					}
					return blank ? null : k === "AND";
				}
				if (k === "DIVIDE") {
					const x = run(0),
						y = run(1);
					if (x == null || y == null) return null;
					return y === 0 ? (n.args.length === 3 ? run(2) : null) : x / y;
				}
				const a = n.args.map(walk),
					[x, y, z] = a;
				if (k === "WEIGHTEDAVG") {
					const pairs = pair(x, y);
					if (pairs.some(([v, w]) => v == null || w == null)) fail("加权平均的数值或权重有缺失");
					const den = total(y);
					if (den === 0) fail("权重合计为零，无法加权");
					return total(pairs.map(([v, w]) => v * w)) / den;
				}
				if (k === "DAYS" || k === "HOURS") {
					const diff = (a, b) => (a == null || b == null ? null : (b - a) / (k === "DAYS" ? 1 : 3600000));
					return Array.isArray(x) ? pair(x, y).map(([a, b]) => diff(a, b)) : diff(x, y);
				}
				if (["COUNTIF", "SUMIF", "DISTINCTCOUNTIF"].includes(k)) {
					const cond = k === "DISTINCTCOUNTIF" ? z : y;
					if (cond == null) return null;
					const test = n.numericTest ? predicate(cond) : a => a != null && a === cond;
					if (k === "COUNTIF") return x.filter(test).length;
					if (k === "DISTINCTCOUNTIF")
						return new Set(
							pair(x, y)
								.filter(([v, w]) => v != null && test(w))
								.map(([v]) => v)
						).size;
					const hit = pair(x, z ?? x).filter(([v]) => test(v));
					if (hit.some(([, amt]) => amt == null)) fail("符合条件的明细缺少求和值");
					return available(x).length ? total(hit.map(([, v]) => v)) : null;
				}
				if (byFn.get(k)?.[0] === "汇总统计") {
					const data = available(a),
						size = data.length;
					if (k === "COUNT") return size;
					if (k === "DISTINCTCOUNT") return new Set(data).size;
					if (!size) return null;
					const avg = total(data) / size;
					if (k === "SUM") return total(data);
					if (k === "AVG") return avg;
					if (k === "MIN") return Math.min(...data);
					if (k === "MAX") return Math.max(...data);
					if (k === "STDDEV") return Math.sqrt(total(data.map(t => (t - avg) ** 2)) / size);
					if (k === "MEDIAN") {
						data.sort((l, r) => l - r);
						return (data[Math.floor((size - 1) / 2)] + data[Math.floor(size / 2)]) / 2;
					}
				}
				if (a.includes(null)) return null;
				if (k === "NOT") return !truth(x);
				if (k === "CONTAINS") return x.includes(y);
				if (n.unresolvedOrder) fail("请在对象建模中选用有序枚举后，用来源样例试算");
				if (n.order) return compare(k, n.order.indexOf(x), n.order.indexOf(y));
				switch (k) {
					case "neg":
						return -num(x);
					case "+":
						return x + y;
					case "-":
						return x - y;
					case "*":
						return x * y;
					case "/":
					case "MOD":
						if (y === 0) fail("分母为零，暂无结果");
						return k === "/" ? x / y : x % y;
					case "^":
					case "POWER":
						return x ** y;
					case "ROUND": {
						const d = y ?? 0;
						if (!Number.isInteger(d) || Math.abs(d) > 12) fail("ROUND 位数应为 -12 到 12 的整数");
						const f = 10 ** d;
						return (Math.sign(x) * Math.round(Math.abs(x) * f * (1 + Number.EPSILON))) / f;
					}
					case "LOG":
						if (y != null && (y <= 0 || y === 1)) fail("对数的底数必须为正数且不能为 1");
						return Math.log(x) / Math.log(y ?? 10);
					case "LN":
						return Math.log(x);
					case "ABS":
						return Math.abs(x);
					case "SQRT":
						return Math.sqrt(x);
					case "FLOOR":
						return Math.floor(x);
					case "CEIL":
						return Math.ceil(x);
					default:
						return compare(k, x, y);
				}
			}
			function walk(n) {
				const r = finite(operation(n));
				if (n.fn && trace.length < 12) {
					const show = v =>
						v == null
							? "空值"
							: isNum(v)
								? Number(v.toPrecision(11))
								: typeof v === "boolean"
									? v
										? "是"
										: "否"
									: m.type === "枚举"
										? textValue(m, v)
										: String(v);
					const label = n.args.length && n.args.every(p => p.key) ? n.fn + "(" + n.args.map(p => p.key).join(", ") + ")" : n.fn;
					trace.push(label + " → " + (Array.isArray(r) ? r.map(show).join("、") : show(r)));
				}
				return r;
			}
			const v = walk(tree);
			if (m.type === "整数" && v != null && !Number.isSafeInteger(v)) fail("结果含小数或超出安全整数范围，请核对仅整数约束");
			return { v, trace };
		} catch (e) {
			return { err: e.message };
		}
	}
	return { parseValue, evaluate };
}
