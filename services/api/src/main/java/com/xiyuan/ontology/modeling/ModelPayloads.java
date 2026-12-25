package com.xiyuan.ontology.modeling;

import java.util.List;
import com.xiyuan.ontology.modeling.api.ApiException;
import com.xiyuan.ontology.modeling.api.ErrorDetail;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Runtime projections omit retired fields; archived storage is left untouched for later migration. */
public final class ModelPayloads {
	private ModelPayloads() { }
	public static ObjectNode object(ObjectNode value) {
		ObjectNode result = value.deepCopy(); result.remove("relationRoles"); return result;
	}
	public static ObjectNode relation(ObjectNode value) {
		ObjectNode result = value.deepCopy(); result.remove(List.of("rolePolicy", "properties", "domainId", "crossDomainDeclared")); return result;
	}
	public static ObjectNode factRelation(ObjectNode value) {
		ObjectNode result = value.deepCopy(); result.remove(List.of("roleId", "roleName", "propertyValues", "domainId", "crossDomainDeclared")); return result;
	}
	public static void rejectRetiredFields(JsonNode value) {
		String field = retiredField(value);
		if (field != null)
			throw ApiException.badRequest("FIELD_REMOVED", "字段已移除，请使用对象属性或普通业务关系：" + field,
				List.of(new ErrorDetail(field, null, value.path("id").asString(null))));
	}
	public static void rejectRelationFields(JsonNode value) {
		rejectRetiredFields(value);
		if (value.has("properties"))
			throw ApiException.badRequest("FIELD_REMOVED", "关系属性能力已移除，请使用对象属性表达业务信息",
				List.of(new ErrorDetail("properties", null, value.path("id").asString(null))));
	}
	public static String retiredField(JsonNode value) {
		for (String field : List.of("relationRoles", "rolePolicy", "roleId", "roleName")) if (value.has(field)) return field;
		return null;
	}
}
