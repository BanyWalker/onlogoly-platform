import type { Domain } from "@/modules/terminology/types";

export interface DomainBinding {
	domainId: string;
	name: string;
	code?: string;
	terminologyDomainId?: string;
	historical?: boolean;
}
const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase();
export function matchesDomain(value: string, domain: Domain): boolean {
	return (
		value === domain.id ||
		normalize(value) === normalize(domain.code) ||
		normalize(value) === normalize(`DOMAIN-${domain.code}`) ||
		normalize(value) === normalize(domain.name)
	);
}
export function resolveDomain(
	value: string | null | undefined,
	domains: Domain[],
	bindings: DomainBinding[] = []
): Domain | undefined {
	if (!value) return undefined;
	const exact = domains.find(d => d.id === value);
	if (exact) return exact;
	const binding = bindings.find(b => b.domainId === value && !b.historical);
	if (binding?.terminologyDomainId) return domains.find(d => d.id === binding.terminologyDomainId);
	const candidates = domains.filter(
		d =>
			matchesDomain(value, d) ||
			(binding &&
				((binding.code && normalize(binding.code) === normalize(d.code)) || normalize(binding.name) === normalize(d.name)))
	);
	return candidates.length === 1 ? candidates[0] : undefined;
}
export function selectedValue(
	domain: Domain,
	current: string | null | undefined,
	domains: Domain[],
	bindings: DomainBinding[] = []
): string {
	// Opening an editor never rewrites historical identities; only explicit selection changes the field.
	if (current && resolveDomain(current, domains, bindings)?.id === domain.id) return current;
	const live = bindings.filter(b => !b.historical);
	const linked = live.find(b => b.domainId === domain.id || b.terminologyDomainId === domain.id);
	if (linked) return linked.domainId;
	const coded = live.filter(
		b => b.domainId === `DOMAIN-${domain.code}` || (b.code && normalize(b.code) === normalize(domain.code))
	);
	if (coded.length === 1) return coded[0]!.domainId;
	const named = live.filter(b => normalize(b.name) === normalize(domain.name));
	return named.length === 1 ? named[0]!.domainId : domain.id;
}
