package com.xiyuan.ontology.modeling;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;

/** Shared lexical validation; DateTime's legacy mode retains local values. */
public final class TemporalValues {

	private TemporalValues() { }

	public static boolean valid(String type, String value, boolean offsetRequired) {
		try {
			switch (type) {
				case "Date" -> LocalDate.parse(value);
				case "DateTime" -> {
					try { OffsetDateTime.parse(value); }
					catch (DateTimeParseException error) {
						if (offsetRequired) return false;
						LocalDateTime.parse(value);
					}
				}
				default -> { return false; }
			}
			return true;
		} catch (DateTimeParseException error) { return false; }
	}

	/** Returns null when the values are invalid or have incomparable time zones. */
	public static Integer compare(String type, String left, String right) {
		try {
			return switch (type) {
				case "Date" -> LocalDate.parse(left).compareTo(LocalDate.parse(right));
				case "DateTime" -> compareDateTime(left, right);
				default -> null;
			};
		} catch (DateTimeParseException error) { return null; }
	}
	private static Integer compareDateTime(String left, String right) {
		try { return OffsetDateTime.parse(left).toInstant().compareTo(OffsetDateTime.parse(right).toInstant()); }
		catch (DateTimeParseException error) {
			try { return LocalDateTime.parse(left).compareTo(LocalDateTime.parse(right)); }
			catch (DateTimeParseException ignored) { return null; }
		}
	}
}
