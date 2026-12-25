package com.xiyuan.ontology.modeling;

import java.util.LinkedHashSet;
import java.util.Set;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Canonical attribute types shared by model import, editing and fact validation. */
public final class AttributeTypes {
	private AttributeTypes() { }

	public static boolean fieldReference(JsonNode field) {
		String type = field.path("dataType").asString("");
		return "FieldReference".equals(type) || ("Reference".equals(type) && field.hasNonNull("fieldReference"));
	}

	public static boolean instanceReference(JsonNode field) {
		return "Reference".equals(field.path("dataType").asString()) && !field.hasNonNull("fieldReference");
	}

	public static String valueType(JsonNode field) {
		String type = field.path("dataType").asString("");
		return "DateTime".equals(type) && "DATE_ONLY".equals(field.path("timeZonePolicy").asString()) ? "Date" : type;
	}

	public static void normalizeDefinition(JsonNode definition) {
		for (JsonNode field : definition.path("attributes")) if (field instanceof ObjectNode item) normalize(item);
		for (JsonNode field : definition.path("recordSchema").path("attributes")) if (field instanceof ObjectNode item) normalize(item);
	}

	/** Only normalize detached definitions. Never rewrite values or historical snapshots in storage. */
	public static void normalize(ObjectNode field) {
		switch (field.path("dataType").asString("")) {
			case "Date" -> field.put("dataType", "DateTime").put("timeZonePolicy", "DATE_ONLY");
			case "FieldReference" -> {
				field.put("dataType", "Reference");
				// A missing legacy configuration must fail validation, never become an instance link.
				if (!field.hasNonNull("fieldReference")) field.putObject("fieldReference");
			}
		}
		if (field.path("fieldReference").path("dataTypes") instanceof ArrayNode types) {
			Set<JsonNode> unique = new LinkedHashSet<>();
			for (JsonNode type : types) unique.add("Date".equals(type.asString()) ? types.stringNode("DateTime") : type);
			types.removeAll();
			unique.forEach(types::add);
		}
	}
}
