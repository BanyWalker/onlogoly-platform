package com.xiyuan.ontology;

import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.junit.jupiter.api.Assertions.assertEquals;

class DefaultDataDirectoryTests {

	@TempDir
	Path root;

	@Test
	void packagedAndDevelopmentLocationsUseSameWorkspace() {
		Path services = root.resolve("services");
		Path api = services.resolve("api");
		Path expected = services.resolve("workspace-data");
		assertEquals(expected, OntologyApiApplication.defaultDataDirectory(api.resolve("target/application.jar")));
		assertEquals(expected, OntologyApiApplication.defaultDataDirectory(api.resolve("target/classes")));
	}

	@Test
	void standaloneJarUsesDirectoryBesideJar() {
		assertEquals(root.resolve("workspace-data"), OntologyApiApplication.defaultDataDirectory(root.resolve("application.jar")));
	}
}
