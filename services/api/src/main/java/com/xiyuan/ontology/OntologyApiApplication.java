package com.xiyuan.ontology;

import java.io.File;
import java.nio.file.Path;
import java.util.Map;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.system.ApplicationHome;

@SpringBootApplication
public class OntologyApiApplication {

	public static void main(String[] args) {
		SpringApplication application = new SpringApplication(OntologyApiApplication.class);
		ApplicationHome home = new ApplicationHome(OntologyApiApplication.class);
		File source = home.getSource();
		application.setDefaultProperties(Map.of("xiyuan.default-data-dir",
				defaultDataDirectory(source == null ? home.getDir().toPath() : source.toPath()).toString()));
		application.run(args);
	}

	static Path defaultDataDirectory(Path source) {
		Path location = source.toAbsolutePath().normalize();
		Path directory = location.toString().endsWith(".jar") ? location.getParent() : location;
		for (Path current = directory; current != null; current = current.getParent()) {
			Path parent = current.getParent();
			if (current.getFileName() != null && current.getFileName().toString().equals("api")
					&& parent != null && parent.getFileName() != null && parent.getFileName().toString().equals("services")) {
				return parent.resolve("workspace-data");
			}
		}
		return directory.resolve("workspace-data");
	}
}
